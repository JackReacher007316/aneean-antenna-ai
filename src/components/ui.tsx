"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Info, X, type LucideIcon } from "lucide-react";

export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => {
      node.close();
    };
  }, []);
  return (
    <dialog
      aria-labelledby={id}
      className={`modal${wide ? " wide" : ""}`}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          const b = e.currentTarget.getBoundingClientRect();
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close();
        }
      }}
    >
      <div className="modal-heading">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close dialog" onClick={close}>
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function InfoButton({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="info-btn"
        aria-label={`About ${label}`}
        title={`About ${label}`}
        onClick={() => setOpen(true)}
      >
        <Info size={15.5} />
      </button>
      {open && (
        <Modal title={label} close={() => setOpen(false)}>
          <div className="help-copy">{children}</div>
          <div className="modal-actions">
            <button type="button" className="btn accent" onClick={() => setOpen(false)}>
              Got it
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Segment<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly (readonly [T, string])[];
  value: T;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" aria-label={label} role="group">
      {items.map(([id, text]) => (
        <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function SelectField({
  label,
  value,
  items,
  onChange,
  icon: Icon,
  compact = false,
}: {
  label: string;
  value: string;
  items: (string | { id: string; name: string })[];
  onChange: (next: string) => void;
  icon?: LucideIcon;
  compact?: boolean;
}) {
  return (
    <label className={`select-field${compact ? " compact" : ""}`}>
      {!compact && <span className="control-label">{label}</span>}
      <span className={`select-wrap${Icon ? " with-icon" : ""}`}>
        {Icon && <Icon size={18} className="field-leading" />}
        <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
          {items.map((item) =>
            typeof item === "string" ? (
              <option key={item}>{item}</option>
            ) : (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ),
          )}
        </select>
        <ChevronDown className="field-caret" size={16} />
      </span>
    </label>
  );
}

export function PanelHeading({
  icon: Icon,
  title,
  children,
  info,
  className = "",
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  info?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`panel-heading ${className}`}>
      <div className="panel-title">
        <Icon className="title-icon" size={20} />
        <h2>{title}</h2>
        {info && <InfoButton label={title}>{info}</InfoButton>}
      </div>
      {children}
    </div>
  );
}

export function PageHeading({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="action-row">{children}</div>}
    </div>
  );
}

export function DropMenu({
  trigger,
  children,
  kind = "btn",
  label,
  align = "right",
}: {
  trigger: ReactNode;
  children: ReactNode;
  kind?: string;
  label: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div
      ref={root}
      className="drop"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={button}
        className={kind}
        onClick={() => setOpen(!open)}
        aria-label={label}
        aria-expanded={open}
      >
        {trigger}
      </button>
      {open && (
        <div
          className={`drop-items ${align}`}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("button,a")) setOpen(false);
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function saveCanvas(canvas: HTMLCanvasElement, filename: string) {
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = filename;
  a.click();
}

export function saveSvg(svg: SVGSVGElement, filename: string) {
  const img = new Image(),
    copy = svg.cloneNode(true) as SVGSVGElement;
  const { width, height } = svg.viewBox.baseVal;
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#151619";
    ctx.fillRect(0, 0, width * 2, height * 2);
    ctx.drawImage(img, 0, 0, width * 2, height * 2);
    saveCanvas(canvas, filename);
  };
  img.src =
    "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
}
