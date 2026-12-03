import {
  type StoreConfigurationInput,
  storeConfigurationInputSchema,
  type User,
  type UserInput,
  userInputSchema,
} from "@mostrador-libre/core";
import { type Authentication, AuthenticationError, type UserSession } from "@mostrador-libre/db";
import { Alert, Button, Field } from "@mostrador-libre/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { messages } from "@/i18n";
import {
  configurationErrors,
  initialStoreConfiguration,
  type StoreConfigurationErrors,
  StoreConfigurationFields,
} from "../store/StoreConfiguration";

const t = messages.users;

function errorText(error: unknown): string {
  if (error instanceof AuthenticationError) {
    if (error.code === "LOCKED") return t.errors.locked;
    if (error.code === "INVALID_PIN") return t.errors.invalidPin;
    if (error.code === "FORBIDDEN") return t.errors.forbidden;
    if (error.code === "ALREADY_CONFIGURED") return t.errors.configured;
  }
  return t.errors.save;
}

export function UserForm({
  setup = false,
  onSave,
}: {
  setup?: boolean;
  onSave(input: UserInput, store?: StoreConfigurationInput): Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<UserInput>({
    defaultValues: { name: "", role: setup ? "owner" : "cashier", pin: "" },
  });
  const [pending, setPending] = useState(false);
  const [error, setMessage] = useState<string>();
  const locked = useRef(false);
  const [store, setStore] = useState(initialStoreConfiguration);
  const [storeErrors, setStoreErrors] = useState<StoreConfigurationErrors>({});

  return (
    <form
      noValidate
      onSubmit={handleSubmit(async (input) => {
        if (locked.current) return;
        const parsed = userInputSchema.safeParse(input);
        const configuration = storeConfigurationInputSchema.safeParse(store);
        if (setup) setStoreErrors(configurationErrors(store));
        if (!parsed.success) {
          for (const issue of parsed.error.issues) {
            const field = issue.path[0];
            if (field === "name" || field === "pin" || field === "role") {
              setError(field, { message: t.errors[field] }, { shouldFocus: true });
            }
          }
          return;
        }
        if (setup && !configuration.success) return;
        locked.current = true;
        setPending(true);
        setMessage(undefined);
        // El PIN sale del formulario antes de esperar el hash o la escritura.
        reset({ name: input.name, role: input.role, pin: "" });
        try {
          await onSave(
            parsed.data,
            setup && configuration.success ? configuration.data : undefined,
          );
          reset({ name: "", role: setup ? "owner" : "cashier", pin: "" });
        } catch (cause) {
          setMessage(errorText(cause));
        } finally {
          locked.current = false;
          setPending(false);
        }
      })}
    >
      {error && <Alert tone="danger" title={error} />}
      <fieldset disabled={pending} className="grid min-w-0 gap-5 border-0 p-0">
        {setup && (
          <StoreConfigurationFields value={store} onChange={setStore} errors={storeErrors} />
        )}
        <Field
          label={t.name}
          {...register("name")}
          error={errors.name?.message ?? ""}
          autoComplete="off"
          autoFocus={!setup}
        />
        {!setup && (
          <div className="ml-field">
            <label htmlFor="new-user-role">{t.role}</label>
            <select
              id="new-user-role"
              {...register("role")}
              className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            >
              <option value="cashier">{t.roles.cashier}</option>
              <option value="owner">{t.roles.owner}</option>
            </select>
          </div>
        )}
        <Field
          label={t.pin}
          hint={t.pinHint}
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          maxLength={6}
          {...register("pin")}
          error={errors.pin?.message ?? ""}
        />
        <Button type="submit">{pending ? t.saving : setup ? t.setup : t.create}</Button>
      </fieldset>
    </form>
  );
}

export function UserAccess({
  authentication,
  onSignIn,
  onSetup,
}: {
  authentication: Authentication;
  onSignIn(session: UserSession): void;
  onSetup(input: UserInput, store: StoreConfigurationInput): Promise<void>;
}) {
  const [state, setState] = useState<{ setup: boolean; users: User[] }>();
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<User>();
  const [pin, setPin] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const locked = useRef(false);
  const generation = useRef(0);
  const load = useCallback(() => {
    const request = ++generation.current;
    setLoadError(false);
    Promise.all([authentication.needsSetup(), authentication.listUsers()]).then(
      ([setup, users]) => {
        if (request === generation.current) setState({ setup, users });
      },
      () => {
        if (request === generation.current) setLoadError(true);
      },
    );
  }, [authentication]);
  useEffect(() => {
    load();
    return () => {
      generation.current++;
    };
  }, [load]);

  if (loadError)
    return (
      <section className="showcase-panel">
        <Alert tone="danger" title={t.errors.load} />
        <Button onClick={load}>{t.retry}</Button>
      </section>
    );
  if (!state) return <p role="status">{t.loading}</p>;
  return (
    <section className="showcase-panel mx-auto w-full max-w-xl" aria-labelledby="access-title">
      <h1 id="access-title">{state.setup ? t.welcome : t.signIn}</h1>
      <p className="mb-6">{state.setup ? t.setupHint : t.selectHint}</p>
      {state.setup ? (
        <UserForm
          setup
          onSave={async (input, store) => {
            if (!store) return;
            try {
              await onSetup(input, store);
            } catch (error) {
              load();
              throw error;
            }
          }}
        />
      ) : (
        <>
          {state.users.length === 0 && <Alert tone="warning" title={t.noUsers} />}
          <div className="grid gap-3 mb-6">
            {state.users.map((user) => (
              <Button
                key={user.id}
                variant={selected?.id === user.id ? "default" : "outline"}
                aria-pressed={selected?.id === user.id}
                disabled={pending}
                onClick={() => {
                  setSelected(user);
                  setPin("");
                  setError(undefined);
                }}
              >
                {user.name} · {t.roles[user.role]}
              </Button>
            ))}
          </div>
          {selected && (
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                if (locked.current) return;
                locked.current = true;
                setPending(true);
                setError(undefined);
                const entered = pin;
                setPin("");
                try {
                  onSignIn(await authentication.signIn(selected.id, entered));
                } catch (cause) {
                  setError(errorText(cause));
                } finally {
                  locked.current = false;
                  setPending(false);
                }
              }}
            >
              {error && <Alert tone="danger" title={error} />}
              <fieldset disabled={pending} className="grid gap-5 border-0 p-0">
                <Field
                  key={selected.id}
                  label={t.pin}
                  hint={t.pinHint}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  value={pin}
                  onChange={(event) => setPin(event.target.value)}
                  autoFocus
                />
                <Button type="submit">{pending ? t.checking : t.enter}</Button>
              </fieldset>
            </form>
          )}
        </>
      )}
    </section>
  );
}

export function UserManagement({
  authentication,
  session,
}: {
  authentication: Authentication;
  session: UserSession;
}) {
  const [created, setCreated] = useState<string>();
  return (
    <section className="showcase-panel mt-8" aria-labelledby="users-title">
      <h2 id="users-title">{t.manage}</h2>
      {created && <Alert tone="success" title={`${t.created} ${created}`} />}
      <UserForm
        onSave={async (input) => {
          setCreated(undefined);
          const user = await authentication.createUser(session, input);
          setCreated(user.name);
        }}
      />
    </section>
  );
}
