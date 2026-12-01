import { createContext, FormEvent, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";

/**
 * Окна подтверждения и ввода в стиле приложения — вместо системных confirm()/prompt() браузера.
 *   const dialog = useDialog();
 *   if (await dialog.confirm({ title: "Отменить мероприятие?", danger: true })) …
 *   const reason = await dialog.prompt({ title: "Причина отклонения" }); // null — нажали «Отмена»
 */
interface BaseOpts {
  title: string;
  text?: ReactNode;
  confirmText?: string;
  danger?: boolean;
}
interface PromptOpts extends BaseOpts {
  label?: string;
  placeholder?: string;
  initial?: string;
  multiline?: boolean;
}
interface State extends PromptOpts {
  kind: "confirm" | "prompt";
  resolve: (v: string | boolean | null) => void;
}

const DialogContext = createContext<{
  confirm: (o: BaseOpts) => Promise<boolean>;
  prompt: (o: PromptOpts) => Promise<string | null>;
}>(null!);

export function DialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State | null>(null);
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  const confirm = useCallback((o: BaseOpts) => new Promise<boolean>((resolve) => {
    setState({ ...o, kind: "confirm", resolve: (v) => resolve(v === true) });
  }), []);
  const prompt = useCallback((o: PromptOpts) => new Promise<string | null>((resolve) => {
    setValue(o.initial ?? "");
    setState({ ...o, kind: "prompt", resolve: (v) => resolve(typeof v === "string" ? v : null) });
  }), []);

  const close = (v: string | boolean | null) => { state?.resolve(v); setState(null); };

  useEffect(() => {
    if (!state) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (state?.kind === "prompt") {
      if (!value.trim()) return;
      close(value.trim());
    } else close(true);
  };

  return (
    <DialogContext.Provider value={{ confirm, prompt }}>
      {children}
      {state && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(null); }}>
          <form className="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-title" onSubmit={submit}>
            <h3 id="dlg-title">{state.title}</h3>
            {state.text && <div className="small muted">{state.text}</div>}
            {state.kind === "prompt" && (
              <label className="form-field">
                {state.label}
                {state.multiline
                  ? <textarea ref={inputRef} rows={3} required placeholder={state.placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
                  : <input ref={inputRef} required placeholder={state.placeholder} value={value} onChange={(e) => setValue(e.target.value)} />}
              </label>
            )}
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => close(null)}>Отмена</button>
              <button className={state.danger ? "btn btn-danger" : "btn"} autoFocus={state.kind === "confirm"}>
                {state.confirmText ?? (state.kind === "prompt" ? "Готово" : "Подтвердить")}
              </button>
            </div>
          </form>
        </div>
      )}
    </DialogContext.Provider>
  );
}

export const useDialog = () => useContext(DialogContext);
