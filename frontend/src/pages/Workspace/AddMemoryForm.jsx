import { useState } from "react";
import { toast } from "sonner";
import { CATEGORIES } from "../../lib/categories";

export function AddMemoryForm({ onCreate, onClose }) {
  const [form, setForm] = useState({ category: "architecture", key: "", value: "" });
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onCreate(form);
      setForm({ category: "architecture", key: "", value: "" });
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Failed to save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="p-3 bg-neutral-900 border border-neutral-800 rounded-md space-y-2.5" data-testid="add-memory-form">
      <select
        data-testid="add-memory-category-select"
        value={form.category}
        onChange={(e) => setForm({ ...form, category: e.target.value })}
        className="w-full bg-neutral-950 border border-neutral-800 rounded px-2 py-1.5 text-xs font-mono text-neutral-200 focus:border-yellow-400 outline-none"
      >
        {CATEGORIES.map((c) => (
          <option key={c.id} value={c.id}>{c.label}</option>
        ))}
      </select>
      <input
        data-testid="add-memory-key-input"
        required maxLength={120}
        value={form.key}
        onChange={(e) => setForm({ ...form, key: e.target.value })}
        placeholder="key, e.g. React Frontend"
        className="w-full bg-neutral-950 border border-neutral-800 rounded px-2 py-1.5 text-xs text-neutral-200 placeholder:text-neutral-600 focus:border-yellow-400 outline-none"
      />
      <textarea
        data-testid="add-memory-value-input"
        required maxLength={2000} rows={2}
        value={form.value}
        onChange={(e) => setForm({ ...form, value: e.target.value })}
        placeholder="value / description"
        className="w-full bg-neutral-950 border border-neutral-800 rounded px-2 py-1.5 text-xs text-neutral-200 placeholder:text-neutral-600 focus:border-yellow-400 outline-none resize-none"
      />
      <div className="flex gap-2">
        <button type="submit" disabled={busy} data-testid="add-memory-submit-button" className="flex-1 bg-yellow-400 hover:bg-yellow-500 disabled:opacity-50 text-black text-xs font-semibold py-1.5 rounded">
          {busy ? "Saving…" : "Save memory"}
        </button>
        <button type="button" onClick={onClose} data-testid="add-memory-cancel-button" className="px-3 text-xs text-neutral-400 hover:text-neutral-200">
          Cancel
        </button>
      </div>
    </form>
  );
}
