import { companyInputSchema, currencyName, currencySchema, DOCUMENT_TEXT, formatMicros, localeSchema, percentToText } from "@ai-quotes/domain";
import { useState, type SyntheticEvent } from "react";
import type { CompanyView } from "../api.ts";
import { useApp } from "../context.ts";
import { AdjustmentFields, TaxFields } from "../editor/Adjustments.tsx";
import { adjustmentForm, readCompanyNumbers, type CompanyForm as CompanyFields } from "../editor/form.ts";
import { shrinkPicture } from "../images.ts";
import { themeSchema } from "../preferences.ts";
import { Dialog, ErrorNote, FileButton, Loaded, PageHeader, SelectField, TextField } from "../ui/components.tsx";
import { useAction, useResource } from "../ui/hooks.ts";
import { useLogo } from "./Quote.tsx";

const LOGO_SIDE = 600;
const LANGUAGES = [
  ["en", "English"],
  ["es", "Español"],
] as const;

const startOfLine = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

export function Settings() {
  const { api, t, user, locale, theme, setLocale, setTheme, signOut, changePassword, demo } = useApp();
  const [isChanging, setChanging] = useState(false);
  // Saving or changing the logo loads the company again, so the logo section is current.
  const company = useResource("company", () => api.company());
  return (
    <>
      <PageHeader title={t.settings.title} />
      {user.role === "owner" ? (
        <Loaded resource={company}>
          {(data) => (
            <>
              <CompanyForm company={data} onSaved={company.reload} />
              <Logo company={data} onChanged={company.reload} />
              <AssistantUsage />
              {demo && (
                <section className="card">
                  <h2>{t.mailbox.title}</h2>
                  <p>{t.mailbox.hint}</p>
                  <a className="button" href="#/mailbox">
                    {t.mailbox.open}
                  </a>
                </section>
              )}
            </>
          )}
        </Loaded>
      ) : (
        <p className="notice">{t.settings.ownerOnly}</p>
      )}
      <section className="card">
        <h2>{t.settings.app}</h2>
        <SelectField
          label={t.settings.language}
          value={locale}
          onValue={(value) => {
            setLocale(localeSchema.parse(value));
          }}
          options={LANGUAGES}
        />
        <SelectField
          label={t.settings.theme}
          value={theme}
          onValue={(value) => {
            setTheme(themeSchema.parse(value));
          }}
          options={themeSchema.options.map((option) => [option, t.settings.themes[option]] as const)}
        />
      </section>
      <section className="card">
        <h2>{t.settings.account}</h2>
        <p>{t.settings.signedInAs(user.name, t.settings.roles[user.role])}</p>
        <div className="actions">
          {changePassword !== null && (
            <button
              type="button"
              onClick={() => {
                setChanging(true);
              }}
            >
              {t.settings.changePassword}
            </button>
          )}
          <button type="button" onClick={signOut}>
            {t.settings.signOut}
          </button>
        </div>
      </section>
      {isChanging && changePassword !== null && (
        <ChangePassword
          change={changePassword}
          onClose={() => {
            setChanging(false);
          }}
        />
      )}
    </>
  );
}

const MIN_PASSWORD_LENGTH = 12;

function ChangePassword({ change, onClose }: {
  change: (current: string, next: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useApp();
  const [form, setForm] = useState({ current: "", next: "", again: "" });
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  const isShort = form.next.length < MIN_PASSWORD_LENGTH;
  const isDifferent = form.next !== form.again;
  const set = (field: keyof typeof form) => (value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (form.current === "" || isShort || isDifferent) return;
    run(async () => {
      await change(form.current, form.next);
      setDone(true);
    });
  };
  return (
    <Dialog title={t.settings.changePassword} onClose={onClose}>
      {done ? (
        <p className="notice ok" role="status">
          {t.settings.passwordChanged}
        </p>
      ) : (
        <form onSubmit={submit} noValidate>
          <TextField
            label={t.settings.currentPassword}
            type="password"
            autoComplete="current-password"
            value={form.current}
            error={tried && form.current === "" ? t.errorsInField.required : undefined}
            onValue={set("current")}
          />
          <TextField
            label={t.settings.newPassword}
            type="password"
            autoComplete="new-password"
            value={form.next}
            hint={tried && isShort ? undefined : t.settings.passwordLength(MIN_PASSWORD_LENGTH)}
            error={tried && isShort ? t.settings.passwordLength(MIN_PASSWORD_LENGTH) : undefined}
            onValue={set("next")}
          />
          <TextField
            label={t.settings.repeatPassword}
            type="password"
            autoComplete="new-password"
            value={form.again}
            error={tried && !isShort && isDifferent ? t.settings.passwordsDiffer : undefined}
            onValue={set("again")}
          />
          <ErrorNote code={error} />
          <div className="actions end">
            <button type="submit" className="primary" disabled={busy}>
              {t.settings.changePassword}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function CompanyForm({ company, onSaved }: { company: CompanyView; onSaved: () => void }) {
  const { api, t, locale, setCurrency } = useApp();
  const [form, setForm] = useState<CompanyFields>(() => ({
    name: company.name,
    locale: company.locale,
    currency: company.currency,
    timeZone: company.timeZone,
    validityDays: String(company.validityDays),
    deposit: adjustmentForm(company.deposit),
    taxes: company.taxes.map((tax) => ({ id: tax.id, name: tax.name, rate: percentToText(tax.ratePpm) })),
  }));
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState(false);
  // The revision this form was filled from or last saved. A later load does not move
  // it, so a change made elsewhere is refused instead of being overwritten.
  const [revision, setRevision] = useState(company.revision);
  const { busy, error, run } = useAction();
  const change = (changes: Partial<typeof form>) => {
    setDone(false);
    setForm((current) => ({ ...current, ...changes }));
  };
  const { input, errors } = readCompanyNumbers(form);
  const parsed = companyInputSchema.safeParse(input);
  const zones = Intl.supportedValuesOf("timeZone");

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (!parsed.success || Object.keys(errors).length > 0) return;
    run(async () => {
      const saved = await api.saveCompany(revision, parsed.data);
      setRevision(saved.revision);
      setCurrency(saved.currency);
      setDone(true);
      onSaved();
    });
  };

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>{t.settings.company}</h2>
      <TextField
        label={t.settings.companyName}
        value={form.name}
        maxLength={200}
        error={tried && form.name.trim() === "" ? t.errorsInField.required : undefined}
        onValue={(name) => {
          change({ name });
        }}
      />
      <SelectField
        label={t.settings.quoteLanguage}
        value={form.locale}
        onValue={(value) => {
          change({ locale: localeSchema.parse(value) });
        }}
        options={LANGUAGES}
      />
      <SelectField
        label={t.settings.currency}
        value={form.currency}
        disabled={company.hasQuotes}
        onValue={(value) => {
          change({ currency: currencySchema.parse(value) });
        }}
        options={currencySchema.options.map((option) => [option, startOfLine(currencyName(option, locale))] as const)}
      />
      <p className="hint">{company.hasQuotes ? t.settings.currencyFixed : t.settings.currencyOnce}</p>
      <SelectField
        label={t.settings.timeZone}
        value={form.timeZone}
        onValue={(timeZone) => {
          change({ timeZone });
        }}
        options={(zones.includes(form.timeZone) ? zones : [form.timeZone, ...zones]).map((zone) => [zone, zone] as const)}
      />
      <TextField
        className="short"
        label={t.settings.validity}
        inputMode="numeric"
        value={form.validityDays}
        error={tried && errors["validityDays"] !== undefined ? t.errorsInField.days : undefined}
        onValue={(validityDays) => {
          change({ validityDays });
        }}
      />
      <p className="hint">{t.settings.startingPoint}</p>
      <h3>{t.settings.taxes}</h3>
      <TaxFields
        taxes={form.taxes}
        errors={tried ? errors : {}}
        onChange={(taxes) => {
          change({ taxes });
        }}
      />
      <AdjustmentFields
        label={t.settings.deposit}
        value={form.deposit}
        error={tried && errors["deposit"] !== undefined ? t.errorsInField[errors["deposit"]] : undefined}
        onChange={(deposit) => {
          change({ deposit });
        }}
      />
      <ErrorNote code={error} />
      {done && (
        <p className="notice ok" role="status">
          {t.common.saved}
        </p>
      )}
      <div className="actions end">
        <button type="submit" className="primary" disabled={busy}>
          {t.settings.saveCompany}
        </button>
      </div>
    </form>
  );
}

/** What the assistant was used for and what it cost, for whoever pays for it. */
function AssistantUsage() {
  const { api, t, locale } = useApp();
  const resource = useResource("assistant usage", async () => {
    const [status, usage] = await Promise.all([api.assistant(), api.assistantUsage()]);
    return { status, usage };
  });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <section className="card">
      <h2>{t.settings.assistant}</h2>
      <Loaded resource={resource}>
        {({ status, usage: { limits, used, calls } }) => (
          <>
            {status === null && <p>{t.settings.assistantOff}</p>}
            {status?.kind === "demo" && <p>{t.settings.assistantDemo}</p>}
            {limits !== null && (
              <dl className="sums">
                <div>
                  <dt>{t.settings.callsToday}</dt>
                  <dd>{t.settings.ofLimit(String(used.callsToday), String(limits.callsPerDay))}</dd>
                </div>
                {status?.kind === "live" && (
                  <div>
                    <dt>{t.settings.spentThisMonth}</dt>
                    <dd>
                      {t.settings.ofLimit(formatMicros(used.microsThisMonth, locale), formatMicros(limits.microsPerMonth, locale))}
                    </dd>
                  </div>
                )}
              </dl>
            )}
            <h3>{t.settings.recentCalls}</h3>
            {calls.length === 0 ? (
              <p className="hint">{t.settings.noCalls}</p>
            ) : (
              <ul className="calls">
                {calls.map((call) => (
                  <li key={call.id}>
                    <span>
                      {t.settings.call(call.quoteNumber)} · {t.settings.callStatus[call.status]}
                      {call.costMicros > 0 && ` · ${formatMicros(call.costMicros, locale)}`}
                    </span>
                    <span className="hint">
                      {call.userName}, {date.format(new Date(call.startedAt))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Loaded>
    </section>
  );
}

function Logo({ company, onChanged }: { company: CompanyView; onChanged: () => void }) {
  const { api, t, locale } = useApp();
  const [version, setVersion] = useState(0);
  const url = useLogo(company, version);
  const { busy, error, run } = useAction();
  return (
    <section className="card">
      <h2>{t.settings.logo}</h2>
      {url !== null && <img className="logo" src={url} alt={DOCUMENT_TEXT[locale].logo(company.name)} />}
      <FileButton
        label={t.settings.chooseLogo}
        hint={t.settings.logoHint}
        accept="image/png,image/jpeg,image/webp"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file === undefined) return;
          run(async () => {
            await api.saveLogo(await shrinkPicture(file, LOGO_SIDE, "image/png"));
            setVersion((value) => value + 1);
            onChanged();
          });
        }}
      />
      <ErrorNote code={error} />
      {url !== null && (
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={() => {
            run(async () => {
              await api.removeLogo();
              onChanged();
            });
          }}
        >
          {t.settings.removeLogo}
        </button>
      )}
    </section>
  );
}
