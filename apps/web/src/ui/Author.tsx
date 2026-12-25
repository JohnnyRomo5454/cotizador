import type { Locale } from "@ai-quotes/domain";
import type { Dictionary } from "../i18n/index.ts";

const SITE = "https://johnnyromo5454.github.io";
/** A link that ends in "?work" keeps the contact details hidden in the rest of the site. */
const kept = () => (new URLSearchParams(location.search).has("work") ? "?work" : "");

export function Author({ t }: { t: Dictionary }) {
  return (
    <a className="author" href={`${SITE}/${kept()}`}>
      {t.demo.author}
    </a>
  );
}

export function OtherDemos({ t, locale }: { t: Dictionary; locale: Locale }) {
  const links = [
    ["operations", t.demo.others.operations],
    ["AI-automation", t.demo.others.crm],
    ["agents", t.demo.others.agents],
    ["ask", t.demo.others.ask],
    ["crew", t.demo.others.crew],
  ] as const;
  return (
    <section className="other-demos" aria-label={t.demo.others.title}>
      <p>{t.demo.others.title}</p>
      {links.map(([path, name]) => (
        <a key={path} href={`${SITE}/${path}/${kept()}#${locale}`}>
          {name}
        </a>
      ))}
    </section>
  );
}
