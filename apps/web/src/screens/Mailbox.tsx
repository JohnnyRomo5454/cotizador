import { useApp } from "../context.ts";
import { formatDateTime } from "../i18n/index.ts";
import { Empty, Loaded, PageHeader } from "../ui/components.tsx";
import { useResource } from "../ui/hooks.ts";

/** What the demo would have sent, so the whole path can be followed without a mail account. */
export function Mailbox() {
  const { api, t, locale } = useApp();
  const mail = useResource("mailbox", () => api.mailbox());
  return (
    <>
      <p>
        <a href="#/settings">← {t.mailbox.back}</a>
      </p>
      <PageHeader title={t.mailbox.title} />
      <p className="notice">{t.mailbox.lead}</p>
      <Loaded resource={mail}>
        {(messages) =>
          messages.length === 0 ? (
            <Empty>{t.mailbox.empty}</Empty>
          ) : (
            <ul className="messages">
              {messages.map((message) => (
                <li className="card" key={message.id}>
                  <h2>{message.subject}</h2>
                  <p className="hint">
                    {t.mailbox.to(message.recipient)} · {formatDateTime(message.sentAt, locale)}
                  </p>
                  <MessageText text={message.body} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

/** Plain text, except that a line that is an address can be opened. */
function MessageText({ text }: { text: string }) {
  return (
    <p className="pre">
      {text.split(/^(https?:\/\/\S+)$/m).map((part, index) =>
        index % 2 === 1 ? (
          <a key={index} href={part}>
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  );
}
