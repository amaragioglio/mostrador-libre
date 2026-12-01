# 0005 — Equipo de agentes y flujo de trabajo

**Estado:** aceptada · **Fecha:** 2026-12-01

## Contexto
El proyecto se construye con varios agentes de IA en paralelo (en Orca, cada uno en su worktree) y un dueño humano que revisa y aprende.

## Decisión
- **Se reparte por tarea, no por departamento.** Cada issue chico va a un agente, en su propia rama y worktree.
- **Roles:**
  - **Claude (chat):** producto, especificaciones, orden de tareas y revisión final de PRs.
  - **Claude Code:** arquitectura y lógica crítica (`core`, `db`, migraciones).
  - **Codex:** pantallas, flujos de interfaz y CI.
  - **OpenCode + DeepSeek:** tareas repetitivas (pruebas extra, textos, documentación, datos de ejemplo).
  - **OpenCode + Kimi:** revisión cruzada de cada PR, con foco en seguridad.
  - **Dueño del repo:** prueba en aparatos reales, aprueba y hace merge.
- **Secuencial primero, paralelo después:** la fase 0 la hace un solo agente para fijar los contratos; desde la fase 1, 2 o 3 agentes en paralelo.
- `AGENTS.md` es la regla común para todos.

## Consecuencias
- Los proveedores externos (DeepSeek, Moonshot) ven el código, que es público; nunca secretos ni datos reales.
- Cada PR tiene al menos una revisión de un modelo distinto al que lo escribió.
