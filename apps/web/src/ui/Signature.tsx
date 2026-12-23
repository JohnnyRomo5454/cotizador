import { SIGNATURE_HEIGHT, SIGNATURE_WIDTH, type Signature } from "@ai-quotes/domain";
import { useRef, type PointerEvent } from "react";
import { extend, pathOf, pointIn } from "./signature.ts";

const VIEW_BOX = `0 0 ${String(SIGNATURE_WIDTH)} ${String(SIGNATURE_HEIGHT)}`;

export function SignatureImage({ signature, label }: { signature: Signature; label: string }) {
  return (
    <svg className="signature" viewBox={VIEW_BOX} role="img" aria-label={label}>
      <path d={pathOf(signature)} />
    </svg>
  );
}

/** A box to draw a name with a finger, a pen or the mouse. Writing the name is always offered beside it. */
export function SignaturePad({ value, onChange, label }: {
  value: Signature;
  onChange: (value: Signature) => void;
  label: string;
}) {
  // Points can arrive faster than the screen is drawn again, so the last drawing is kept here.
  const drawing = useRef<Signature>(value);
  const pointer = useRef<number | null>(null);
  const read = (event: PointerEvent<SVGSVGElement>) =>
    pointIn(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
  const show = (next: Signature) => {
    drawing.current = next;
    onChange(next);
  };
  return (
    <svg
      className="signature pad"
      viewBox={VIEW_BOX}
      role="img"
      aria-label={label}
      onPointerDown={(event) => {
        if (pointer.current !== null) return;
        pointer.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        show([...value, [read(event)]]);
      }}
      onPointerMove={(event) => {
        if (pointer.current !== event.pointerId) return;
        const strokes = drawing.current;
        show([...strokes.slice(0, -1), extend(strokes.at(-1) ?? [], read(event))]);
      }}
      onPointerUp={() => {
        pointer.current = null;
      }}
      onPointerCancel={() => {
        pointer.current = null;
      }}
    >
      <path d={pathOf(value)} />
    </svg>
  );
}
