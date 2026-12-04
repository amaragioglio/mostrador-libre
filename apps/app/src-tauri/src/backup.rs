//! Respaldo y restauración de la base (issue #6, ADR 0001: "el archivo es el
//! negocio").
//!
//! - **Copia consistente:** `VACUUM INTO` en la conexión de escritura de Rust
//!   (ver `Database::copy_to`). No se copia el archivo en uso: con WAL, una
//!   copia del archivo puede quedar sin las últimas ventas o a medio escribir.
//!   La interfaz no puede hacer esta copia por su cuenta: el autorizador de
//!   `db_transaction` y `db_select` le niega `ATTACH` y `VACUUM INTO`.
//! - **Rotación:** una copia por día (`diario-AAAA-MM-DD.db`, quedan las
//!   últimas 7) y una por semana ISO (`semanal-AAAA-Wss.db`, quedan las
//!   últimas 4). Antes de restaurar se guarda la base de ese momento
//!   (`antes-de-restaurar-….db`, quedan las últimas 3).
//! - **Solo la carpeta de respaldos:** la interfaz nunca manda una ruta, solo
//!   el *nombre* de un respaldo de la lista. Rust lo valida contra los tres
//!   formatos de arriba (sin `/`, `\` ni `..`) y lo busca dentro de la carpeta.
//! - **Restaurar pide confirmación:** son dos pasos. `backup_restore_check`
//!   valida el archivo y devuelve un código de un solo uso; recién
//!   `backup_restore` con ese código reemplaza la base. Una sola llamada no
//!   puede borrar los datos del comercio por error.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode};
use sqlx::{ConnectOptions, Connection};

use crate::db::{
    expected_schema, local_time, migrate_file, migration_checksums, schema_of, Database,
    DatabaseState, MigrationSpec, Writer, MIGRATIONS,
};

/// Carpeta de respaldos, dentro de la carpeta de datos de la app.
pub const BACKUP_DIR: &str = "respaldos";

pub const KEEP_DAILY: usize = 7;
pub const KEEP_WEEKLY: usize = 4;
pub const KEEP_BEFORE_RESTORE: usize = 3;

/// Cada cuánto se actualiza la copia del día mientras la app está abierta.
pub const AUTOMATIC_INTERVAL: Duration = Duration::from_secs(60 * 60);

/// Cuánto vale el código de confirmación de una restauración.
const CONFIRMATION_TTL: Duration = Duration::from_secs(5 * 60);

const DAILY_PREFIX: &str = "diario-";
const WEEKLY_PREFIX: &str = "semanal-";
const BEFORE_RESTORE_PREFIX: &str = "antes-de-restaurar-";
const EXTENSION: &str = ".db";

/// Primeros bytes de todo archivo de SQLite.
const SQLITE_HEADER: &[u8; 16] = b"SQLite format 3\0";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BackupKind {
    Daily,
    Weekly,
    BeforeRestore,
}

/// Un respaldo de la carpeta, tal como lo ve la interfaz.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    /// Nombre del archivo: es lo único que la interfaz manda de vuelta.
    pub name: String,
    pub kind: BackupKind,
    /// Fecha del nombre: `AAAA-MM-DD`, `AAAA-Wss` o `AAAA-MM-DD-HHMMSS`.
    pub label: String,
    pub size_bytes: u64,
}

/// Lo que devuelve el primer paso de restaurar: qué se va a restaurar y el
/// código para confirmarlo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreCheck {
    pub backup: BackupInfo,
    /// Última migración que tiene el respaldo. Si es menor que la de la app,
    /// al restaurar se aplican las que falten.
    pub schema_version: i64,
    pub token: String,
}

/// Clasifica un nombre de archivo. Devuelve `None` si no es exactamente uno de
/// los tres formatos: así nunca se lee, restaura ni borra otra cosa.
pub fn classify(name: &str) -> Option<(BackupKind, &str)> {
    let stem = name.strip_suffix(EXTENSION)?;
    let digits = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    let is_date = |text: &str| {
        let parts: Vec<&str> = text.split('-').collect();
        parts.len() == 3
            && parts[0].len() == 4
            && parts[1].len() == 2
            && parts[2].len() == 2
            && parts.iter().all(|p| digits(p))
    };
    if let Some(label) = stem.strip_prefix(DAILY_PREFIX) {
        return is_date(label).then_some((BackupKind::Daily, label));
    }
    if let Some(label) = stem.strip_prefix(WEEKLY_PREFIX) {
        let ok = matches!(label.split_once("-W"), Some((year, week))
            if year.len() == 4 && digits(year) && week.len() == 2 && digits(week));
        return ok.then_some((BackupKind::Weekly, label));
    }
    if let Some(label) = stem.strip_prefix(BEFORE_RESTORE_PREFIX) {
        let ok = label.len() == 17
            && label.is_ascii()
            && is_date(&label[..10])
            && label.as_bytes()[10] == b'-'
            && digits(&label[11..]);
        return ok.then_some((BackupKind::BeforeRestore, label));
    }
    None
}

/// Un día del calendario, para nombrar los respaldos.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Day {
    pub year: i32,
    pub month: u32,
    pub day: u32,
}

impl Day {
    /// Lee `AAAA-MM-DD`.
    pub fn parse(text: &str) -> Option<Self> {
        let mut parts = text.splitn(3, '-');
        let day = Self {
            year: parts.next()?.parse().ok()?,
            month: parts.next()?.parse().ok()?,
            day: parts.next()?.parse().ok()?,
        };
        ((1..=12).contains(&day.month) && (1..=31).contains(&day.day)).then_some(day)
    }

    /// Días desde el 1970-01-01 (algoritmo `days_from_civil` de H. Hinnant).
    fn days_since_epoch(self) -> i64 {
        let year = i64::from(self.year) - i64::from(self.month <= 2);
        let era = year.div_euclid(400);
        let year_of_era = year - era * 400;
        let month = i64::from(self.month);
        let day_of_year =
            (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + i64::from(self.day) - 1;
        let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
        era * 146_097 + day_of_era - 719_468
    }

    /// Año y número de semana ISO 8601 (la semana empieza el lunes y es del
    /// año al que pertenece su jueves).
    pub fn iso_week(self) -> (i32, u32) {
        let days = self.days_since_epoch();
        // El 1970-01-01 fue jueves: con lunes = 0, el jueves es 3.
        let weekday = (days + 3).rem_euclid(7);
        let thursday = days - weekday + 3;
        // El año del jueves: empezar por el año del día y corregir en los bordes.
        let mut year = self.year;
        if thursday
            < (Day {
                year,
                month: 1,
                day: 1,
            })
            .days_since_epoch()
        {
            year -= 1;
        } else if thursday
            >= (Day {
                year: year + 1,
                month: 1,
                day: 1,
            })
            .days_since_epoch()
        {
            year += 1;
        }
        let first = (Day {
            year,
            month: 1,
            day: 1,
        })
        .days_since_epoch();
        (year, ((thursday - first) / 7 + 1) as u32)
    }

    pub fn daily_name(self) -> String {
        format!(
            "{DAILY_PREFIX}{:04}-{:02}-{:02}{EXTENSION}",
            self.year, self.month, self.day
        )
    }

    pub fn weekly_name(self) -> String {
        let (year, week) = self.iso_week();
        format!("{WEEKLY_PREFIX}{year:04}-W{week:02}{EXTENSION}")
    }
}

/// Los respaldos de la carpeta, del más nuevo al más viejo (dentro de cada
/// tipo, el nombre ordena por fecha).
pub fn list(dir: &Path) -> Result<Vec<BackupInfo>, String> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(format!("No se pudo leer la carpeta de respaldos: {error}")),
    };
    let mut backups = Vec::new();
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let Some((kind, label)) = classify(&name) else {
            continue;
        };
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if !metadata.is_file() {
            continue;
        }
        backups.push(BackupInfo {
            label: label.to_owned(),
            name,
            kind,
            size_bytes: metadata.len(),
        });
    }
    backups.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(backups)
}

/// Borra los respaldos de más de cada tipo, empezando por los más viejos.
/// Solo toca archivos con los nombres de `classify`.
pub fn rotate(dir: &Path) -> Result<(), String> {
    let backups = list(dir)?;
    for (kind, keep) in [
        (BackupKind::Daily, KEEP_DAILY),
        (BackupKind::Weekly, KEEP_WEEKLY),
        (BackupKind::BeforeRestore, KEEP_BEFORE_RESTORE),
    ] {
        for old in backups.iter().filter(|b| b.kind == kind).skip(keep) {
            std::fs::remove_file(dir.join(&old.name))
                .map_err(|e| format!("No se pudo borrar el respaldo viejo {}: {e}", old.name))?;
        }
    }
    Ok(())
}

/// Revisa que un archivo sea una base de esta app, sana y que esta versión
/// pueda abrir. Devuelve la última migración que tiene.
///
/// - Encabezado de SQLite, `integrity_check` y `foreign_key_check`.
/// - Cada migración aplicada es una de la app (versión y checksum), en orden,
///   y ninguna es más nueva que esta versión.
/// - La estructura (tablas, índices…) es **exactamente** la que dejan esas
///   migraciones: una base con una tabla borrada no pasa, aunque su registro
///   de migraciones diga que está completa.
pub async fn validate(migrations: &'static [MigrationSpec], path: &Path) -> Result<i64, String> {
    let not_valid =
        |why: &str| format!("El archivo no es un respaldo válido de Mostrador Libre: {why}");

    let mut header = [0_u8; 16];
    {
        use std::io::Read;
        let mut file =
            std::fs::File::open(path).map_err(|e| format!("No se pudo abrir el respaldo: {e}"))?;
        file.read_exact(&mut header)
            .map_err(|_| not_valid("es demasiado chico para ser una base"))?;
    }
    if &header != SQLITE_HEADER {
        return Err(not_valid("no es una base de SQLite"));
    }

    let mut conn = SqliteConnectOptions::new()
        .filename(path)
        .read_only(true)
        .connect()
        .await
        .map_err(|e| not_valid(&e.to_string()))?;
    let result = check_contents(migrations, &mut conn).await;
    let _ = conn.close().await;
    result.map_err(|why| not_valid(&why))
}

async fn check_contents(
    migrations: &'static [MigrationSpec],
    conn: &mut sqlx::SqliteConnection,
) -> Result<i64, String> {
    let integrity: Vec<String> = sqlx::query_scalar("PRAGMA integrity_check")
        .fetch_all(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;
    if integrity != ["ok"] {
        return Err(format!("está dañado ({})", integrity.join("; ")));
    }
    let broken_references: Vec<sqlx::sqlite::SqliteRow> = sqlx::query("PRAGMA foreign_key_check")
        .fetch_all(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;
    if !broken_references.is_empty() {
        return Err("tiene referencias rotas entre tablas".into());
    }

    let has_migrations: i64 = sqlx::query_scalar(
        "select count(*) from sqlite_master where type = 'table' and name = '_sqlx_migrations'",
    )
    .fetch_one(&mut *conn)
    .await
    .map_err(|e| e.to_string())?;
    if has_migrations == 0 {
        return Err("no tiene el registro de migraciones de la app".into());
    }

    let applied: Vec<(i64, Vec<u8>, bool)> =
        sqlx::query_as("select version, checksum, success from _sqlx_migrations order by version")
            .fetch_all(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;
    let expected = migration_checksums(migrations);
    if applied.is_empty() {
        return Err("no tiene ninguna migración aplicada".into());
    }
    for (index, (version, checksum, success)) in applied.iter().enumerate() {
        if !success {
            return Err(format!("la migración {version} quedó a medias"));
        }
        match expected.get(index) {
            Some((known, known_checksum)) if known == version => {
                if known_checksum != checksum {
                    return Err(format!("la migración {version} no es la de la app"));
                }
            }
            Some(_) => return Err(format!("falta una migración antes de la {version}")),
            None => {
                return Err(format!(
                    "es de una versión más nueva de la app (migración {version}); actualiza la app antes de restaurarlo"
                ))
            }
        }
    }

    let expected_structure = expected_schema(&migrations[..applied.len()]).await?;
    if schema_of(conn).await? != expected_structure {
        return Err("le faltan o le sobran tablas o índices de la app".into());
    }
    Ok(applied.last().map_or(0, |(version, _, _)| *version))
}

/// Lo que devuelve restaurar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    pub restored: BackupInfo,
    /// Dónde quedó la base que había antes, dentro de la carpeta de
    /// respaldos. `None` si no se pudo copiar (por ejemplo, porque estaba
    /// dañada: justo el caso en que se restaura).
    pub previous_saved_as: Option<String>,
    /// `true` si la base no se podía abrir: el archivo se reemplazó en el
    /// disco y la app se reinicia para abrirlo.
    pub restart_required: bool,
}

/// Deja la copia como un archivo suelto, sin modo WAL: se puede llevar en un
/// pendrive y abrir sin los archivos `-wal` y `-shm` al lado.
async fn standalone(path: &Path) -> Result<(), String> {
    let conn = SqliteConnectOptions::new()
        .filename(path)
        .journal_mode(SqliteJournalMode::Delete)
        .connect()
        .await
        .map_err(|e| format!("No se pudo preparar el respaldo: {e}"))?;
    conn.close()
        .await
        .map_err(|e| format!("No se pudo preparar el respaldo: {e}"))
}

/// Un código de confirmación pendiente.
struct Pending {
    token: String,
    name: String,
    expires: Instant,
}

fn new_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let mut first = RandomState::new().build_hasher();
    first.write_u128(nanos);
    let mut second = RandomState::new().build_hasher();
    second.write_u64(first.finish());
    format!("{:016x}{:016x}", first.finish(), second.finish())
}

/// Las migraciones de la app: las de la base abierta o, si no abrió, las de
/// esta versión.
fn migrations_of(db: Option<&Database>) -> &'static [MigrationSpec] {
    db.map_or(MIGRATIONS, Database::migrations)
}

/// Archivos de la base en el disco: el `.db` y los de WAL.
fn database_files(database: &Path) -> [PathBuf; 3] {
    let with_suffix = |suffix: &str| {
        let mut name = database.as_os_str().to_owned();
        name.push(suffix);
        PathBuf::from(name)
    };
    [
        with_suffix("-wal"),
        with_suffix("-shm"),
        database.to_path_buf(),
    ]
}

/// Carpeta (dentro de la de respaldos) donde quedan los archivos de una base
/// que no abría, tal como estaban. Nunca se rotan ni se borran solos.
pub const DAMAGED_DIR: &str = "danadas";

/// La carpeta de respaldos y el estado de la restauración en curso.
pub struct Backups {
    dir: PathBuf,
    /// El archivo de la base del comercio, para reemplazarlo si no abre.
    database: PathBuf,
    /// Un respaldo o una restauración a la vez (el automático y el manual
    /// escriben el mismo archivo del día).
    busy: tauri::async_runtime::Mutex<()>,
    pending: Mutex<Option<Pending>>,
    /// Para las pruebas: se llama con la conexión de escritura tomada, justo
    /// antes de reemplazar la base.
    #[cfg(test)]
    pub(crate) before_replace: Mutex<Option<Box<dyn Fn() + Send>>>,
}

impl Backups {
    pub fn new(dir: PathBuf, database: PathBuf) -> Self {
        Self {
            dir,
            database,
            busy: tauri::async_runtime::Mutex::new(()),
            pending: Mutex::new(None),
            #[cfg(test)]
            before_replace: Mutex::new(None),
        }
    }

    #[cfg(test)]
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn list(&self) -> Result<Vec<BackupInfo>, String> {
        list(&self.dir)
    }

    fn info(&self, name: &str) -> Result<BackupInfo, String> {
        self.list()?
            .into_iter()
            .find(|b| b.name == name)
            .ok_or_else(|| format!("No existe el respaldo {name}"))
    }

    /// Hace (o rehace) la copia de `day` y, si esa semana todavía no tiene,
    /// también la semanal. Después borra las que sobran.
    pub async fn create_for(&self, db: &Database, day: Day) -> Result<BackupInfo, String> {
        let _busy = self.busy.lock().await;
        std::fs::create_dir_all(&self.dir)
            .map_err(|e| format!("No se pudo crear la carpeta de respaldos: {e}"))?;

        let daily = day.daily_name();
        let mut writer = db.writer().await?;
        let written = self
            .write_checked(&mut writer, Some(db.migrations()), &daily)
            .await;
        writer.release();
        written?;

        let weekly = self.dir.join(day.weekly_name());
        if !weekly.exists() {
            // La copia del día ya está cerrada y revisada: copiar el archivo es seguro.
            let partial = self.dir.join(format!(".{}.tmp", day.weekly_name()));
            std::fs::copy(self.dir.join(&daily), &partial)
                .and_then(|_| std::fs::rename(&partial, &weekly))
                .map_err(|e| format!("No se pudo guardar el respaldo semanal: {e}"))?;
        }

        rotate(&self.dir)?;
        self.info(&daily)
    }

    /// La copia del día de hoy (según el reloj del equipo).
    pub async fn create_today(&self, db: &Database) -> Result<BackupInfo, String> {
        let today = local_time("%Y-%m-%d").await?;
        let day = Day::parse(&today).ok_or_else(|| format!("Fecha inesperada: {today}"))?;
        self.create_for(db, day).await
    }

    /// Escribe `name` en la carpeta: primero en un archivo temporal, lo
    /// revisa con `validate` (si se pasan las migraciones) y recién entonces
    /// reemplaza al anterior. Si algo falla, el respaldo anterior queda como
    /// estaba.
    ///
    /// La copia de antes de restaurar no se revisa (`None`): guarda la base
    /// como está, aunque le falte una tabla. Si alguien intenta restaurarla
    /// después, `check_restore` la rechaza igual.
    async fn write_checked(
        &self,
        writer: &mut Writer,
        migrations: Option<&'static [MigrationSpec]>,
        name: &str,
    ) -> Result<(), String> {
        let partial = self.dir.join(format!(".{name}.tmp"));
        let _ = std::fs::remove_file(&partial);
        let mut result = writer.copy_to(&partial).await;
        if result.is_ok() {
            result = standalone(&partial).await;
        }
        if let (true, Some(migrations)) = (result.is_ok(), migrations) {
            result = validate(migrations, &partial).await.map(|_| ());
        }
        if result.is_ok() {
            result = std::fs::rename(&partial, self.dir.join(name))
                .map_err(|e| format!("No se pudo guardar el respaldo: {e}"));
        }
        if result.is_err() {
            let _ = std::fs::remove_file(&partial);
        }
        result
    }

    /// Primer paso de restaurar: valida el respaldo y devuelve un código de
    /// confirmación. No cambia nada. Funciona aunque la base no haya abierto
    /// (`db` en `None`): es justo cuando más hace falta.
    pub async fn check_restore(
        &self,
        db: Option<&Database>,
        name: &str,
    ) -> Result<RestoreCheck, String> {
        let backup = self.info(name)?;
        let schema_version = validate(migrations_of(db), &self.dir.join(&backup.name)).await?;
        let token = new_token();
        *self.pending.lock().unwrap_or_else(|e| e.into_inner()) = Some(Pending {
            token: token.clone(),
            name: backup.name.clone(),
            expires: Instant::now() + CONFIRMATION_TTL,
        });
        Ok(RestoreCheck {
            backup,
            schema_version,
            token,
        })
    }

    /// Copia el respaldo a un archivo temporal, le aplica las migraciones que
    /// le falten y lo valida entero. Todo **antes** de tocar la base del
    /// comercio: si una migración falla, la base actual queda como estaba.
    async fn prepare(
        &self,
        migrations: &'static [MigrationSpec],
        source: &Path,
    ) -> Result<PathBuf, String> {
        let prepared = self.dir.join(".restaurando.tmp");
        let _ = std::fs::remove_file(&prepared);
        let mut result = std::fs::copy(source, &prepared)
            .map(|_| ())
            .map_err(|e| format!("No se pudo preparar el respaldo: {e}"));
        if result.is_ok() {
            result = migrate_file(&prepared, migrations)
                .await
                .map_err(|e| format!("No se pudo poner al día el respaldo: {e}"));
        }
        if result.is_ok() {
            result = validate(migrations, &prepared).await.map(|_| ());
        }
        match result {
            Ok(()) => Ok(prepared),
            Err(error) => {
                let _ = std::fs::remove_file(&prepared);
                Err(error)
            }
        }
    }

    /// Segundo paso: con el código del primero, restaura.
    ///
    /// 1. Vuelve a validar el respaldo (pudo cambiar entre los dos pasos).
    /// 2. Lo prepara aparte: copia temporal, migrada y validada.
    /// 3. Toma la conexión de escritura en exclusiva y, **sin soltarla**,
    ///    guarda la base actual en `antes-de-restaurar-…` y la reemplaza. Ninguna
    ///    venta puede entrar entre esa copia y el reemplazo.
    ///
    /// Si la base no abrió (`db` en `None`), no hay conexión que usar: los
    /// archivos dañados se apartan a `respaldos/danadas/…`, el respaldo
    /// preparado ocupa su lugar y la app se reinicia (`restart_required`).
    pub async fn restore(
        &self,
        db: Option<&Database>,
        token: &str,
    ) -> Result<RestoreResult, String> {
        // El código se usa una sola vez, salga bien o mal.
        let pending = self
            .pending
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        let name = match pending {
            Some(p) if p.token == token && Instant::now() <= p.expires => p.name,
            Some(p) if p.token == token => {
                return Err("La confirmación venció: revisa el respaldo otra vez.".into())
            }
            _ => return Err("Falta confirmar la restauración: revisa el respaldo primero.".into()),
        };

        let _busy = self.busy.lock().await;
        let migrations = migrations_of(db);
        let backup = self.info(&name)?;
        validate(migrations, &self.dir.join(&backup.name)).await?;
        let prepared = self
            .prepare(migrations, &self.dir.join(&backup.name))
            .await?;
        let stamp = local_time("%Y-%m-%d-%H%M%S").await;

        let result = match db {
            Some(db) => self.replace_open(db, &prepared, stamp.ok()).await,
            None => match stamp {
                Ok(stamp) => self.replace_files(&prepared, stamp).await,
                Err(error) => Err(error),
            },
        };
        let _ = std::fs::remove_file(&prepared);
        let (previous_saved_as, restart_required) = result?;
        rotate(&self.dir)?;
        Ok(RestoreResult {
            restored: backup,
            previous_saved_as,
            restart_required,
        })
    }

    /// Restaurar con la base abierta: todo con la conexión de escritura tomada.
    async fn replace_open(
        &self,
        db: &Database,
        prepared: &Path,
        stamp: Option<String>,
    ) -> Result<(Option<String>, bool), String> {
        let mut writer = db.writer().await?;
        // La base de ahora se guarda antes de pisarla. Si está dañada y no se
        // puede copiar, se restaura igual: es justo para lo que sirve el respaldo.
        let mut previous_saved_as = None;
        if let Some(stamp) = stamp {
            let name = format!("{BEFORE_RESTORE_PREFIX}{stamp}{EXTENSION}");
            let saved = self.write_checked(&mut writer, None, &name).await;
            if saved.is_ok() {
                previous_saved_as = Some(name);
            }
        }
        #[cfg(test)]
        if let Some(hook) = self
            .before_replace
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
        {
            hook();
        }
        writer.replace_with(prepared).await?;
        writer.release();
        Ok((previous_saved_as, false))
    }

    /// Restaurar con la base cerrada (no abrió): se reemplaza el archivo.
    async fn replace_files(
        &self,
        prepared: &Path,
        stamp: String,
    ) -> Result<(Option<String>, bool), String> {
        let aside = self.dir.join(DAMAGED_DIR).join(&stamp);
        std::fs::create_dir_all(&aside)
            .map_err(|e| format!("No se pudo apartar la base dañada: {e}"))?;
        // Primero `-wal` y `-shm`, después el `.db`: un `-wal` viejo nunca
        // queda al lado de la base nueva. Si algo falla, se devuelve todo.
        let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
        for file in database_files(&self.database) {
            if !file.exists() {
                continue;
            }
            let target = aside.join(file.file_name().unwrap_or_default());
            if let Err(error) = std::fs::rename(&file, &target) {
                for (from, to) in moved.iter().rev() {
                    let _ = std::fs::rename(to, from);
                }
                return Err(format!(
                    "No se pudo apartar la base dañada ({error}). Cierra la app, ábrela otra vez e intenta de nuevo."
                ));
            }
            moved.push((file, target));
        }
        if let Err(error) = std::fs::copy(prepared, &self.database) {
            let _ = std::fs::remove_file(&self.database);
            for (from, to) in moved.iter().rev() {
                let _ = std::fs::rename(to, from);
            }
            return Err(format!("No se pudo restaurar el respaldo: {error}"));
        }
        let saved_as = (!moved.is_empty()).then(|| format!("{DAMAGED_DIR}/{stamp}"));
        Ok((saved_as, true))
    }
}

/// Lo que guarda Tauri: la carpeta de respaldos o por qué no se encontró.
pub type BackupState = Result<Backups, String>;

fn backups_ready(backups: &BackupState) -> Result<&Backups, String> {
    backups.as_ref().map_err(Clone::clone)
}

/// Respaldo automático: actualiza la copia de hoy al arrancar y después cada
/// hora, mientras la app esté abierta. Corre en su propio hilo.
pub fn start_automatic(app: tauri::AppHandle) {
    use tauri::Manager;
    std::thread::spawn(move || loop {
        let db = app.state::<DatabaseState>();
        let backups = app.state::<BackupState>();
        if let (Ok(db), Ok(backups)) = (db.inner(), backups.inner()) {
            if let Err(error) = tauri::async_runtime::block_on(backups.create_today(db)) {
                eprintln!("Respaldo automático: {error}");
            }
        }
        std::thread::sleep(AUTOMATIC_INTERVAL);
    });
}

/// Listar, revisar y restaurar funcionan aunque la base no haya abierto: un
/// archivo dañado no puede dejar al comercio sin poder volver a su respaldo.
#[tauri::command]
pub async fn backup_list(
    backups: tauri::State<'_, BackupState>,
) -> Result<Vec<BackupInfo>, String> {
    backups_ready(&backups)?.list()
}

#[tauri::command]
pub async fn backup_create(
    db: tauri::State<'_, DatabaseState>,
    backups: tauri::State<'_, BackupState>,
) -> Result<BackupInfo, String> {
    let db = db.inner().as_ref().map_err(Clone::clone)?;
    backups_ready(&backups)?.create_today(db).await
}

#[tauri::command]
pub async fn backup_restore_check(
    db: tauri::State<'_, DatabaseState>,
    backups: tauri::State<'_, BackupState>,
    name: String,
) -> Result<RestoreCheck, String> {
    backups_ready(&backups)?
        .check_restore(db.inner().as_ref().ok(), &name)
        .await
}

#[tauri::command]
pub async fn backup_restore(
    app: tauri::AppHandle,
    db: tauri::State<'_, DatabaseState>,
    backups: tauri::State<'_, BackupState>,
    token: String,
) -> Result<RestoreResult, String> {
    let result = backups_ready(&backups)?
        .restore(db.inner().as_ref().ok(), &token)
        .await?;
    if result.restart_required {
        // La base nueva se abre al arrancar, como siempre.
        app.request_restart();
    }
    Ok(result)
}

#[cfg(test)]
mod tests;
