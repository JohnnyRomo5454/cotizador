import { currencyNote, formatCalendarDate, formatMoney, type CustomerDocument, type Locale } from "@ai-quotes/domain";

interface MailContent {
  readonly document: CustomerDocument;
  readonly url: string;
}

interface Written {
  readonly subject: string;
  readonly text: string;
}

const TEXT = {
  en: {
    greeting: (name: string) => `Hello ${name},`,
    quoteSubject: (company: string, number: number) => `Your quote #${String(number)} from ${company}`,
    quote: "Your quote is ready:",
    total: (amount: string) => `Total: ${amount}`,
    options: "It has optional items you can add.",
    validUntil: (date: string) => `You can accept it until ${date}.`,
    open: "Read it, ask a question, accept it or decline it here:",
    reminderSubject: (company: string, date: string) => `Your quote from ${company} is valid until ${date}`,
    reminder: "This is a reminder about your quote:",
    answerSubject: (company: string, number: number) => `${company} answered your question about quote #${String(number)}`,
    asked: "You asked:",
    answered: "The answer:",
    personal: "This link is personal. Anyone who has it can answer the quote.",
  },
  es: {
    greeting: (name: string) => `Hola, ${name}:`,
    quoteSubject: (company: string, number: number) => `Tu cotización #${String(number)} de ${company}`,
    quote: "Tu cotización está lista:",
    total: (amount: string) => `Total: ${amount}`,
    options: "Tiene opciones que puedes agregar.",
    validUntil: (date: string) => `Puedes aceptarla hasta el ${date}.`,
    open: "Léela, haz una pregunta, acéptala o recházala aquí:",
    reminderSubject: (company: string, date: string) => `Tu cotización de ${company} vale hasta el ${date}`,
    reminder: "Te recordamos tu cotización:",
    answerSubject: (company: string, number: number) => `${company} respondió tu pregunta sobre la cotización #${String(number)}`,
    asked: "Preguntaste:",
    answered: "La respuesta:",
    personal: "Este enlace es personal. Quien lo tenga puede responder la cotización.",
  },
} as const satisfies Record<Locale, unknown>;

function letter(document: CustomerDocument, paragraphs: readonly string[]): string {
  const t = TEXT[document.locale];
  return [t.greeting(document.customerName), ...paragraphs, t.personal, document.companyName].join("\n\n");
}

function offer({ document, url }: MailContent, opening: string): string {
  const { locale, currency, title, totals, validUntil, lines } = document;
  const t = TEXT[locale];
  const note = currencyNote(currency, locale);
  const facts = [
    title,
    t.total(formatMoney(totals.totalCents, locale, currency)),
    ...(note === null ? [] : [note]),
    ...(lines.some((line) => line.optional) ? [t.options] : []),
    ...(validUntil === null ? [] : [t.validUntil(formatCalendarDate(validUntil, locale))]),
  ];
  return letter(document, [`${opening}\n${facts.join("\n")}`, `${t.open}\n${url}`]);
}

export function quoteMail(content: MailContent): Written {
  const { locale, companyName, number } = content.document;
  const t = TEXT[locale];
  return { subject: t.quoteSubject(companyName, number), text: offer(content, t.quote) };
}

export function reminderMail(content: MailContent): Written {
  const { locale, companyName, validUntil } = content.document;
  const t = TEXT[locale];
  const date = validUntil === null ? "" : formatCalendarDate(validUntil, locale);
  return { subject: t.reminderSubject(companyName, date), text: offer(content, t.reminder) };
}

export function answerMail(content: MailContent, question: string, answer: string): Written {
  const { locale, companyName, number } = content.document;
  const t = TEXT[locale];
  const paragraphs = [`${t.asked}\n${question}`, `${t.answered}\n${answer}`, `${t.open}\n${content.url}`];
  return { subject: t.answerSubject(companyName, number), text: letter(content.document, paragraphs) };
}
