import { useCallback } from "react";
import { toast } from "sonner";
import { api, API_BASE } from "../../lib/api";

/**
 * Custom hook encapsulating the SSE chat-stream wire protocol.
 * Mints a short-lived stream token (audience='stream', 60s TTL) before
 * opening the stream so the long-lived JWT never lands in URLs / logs.
 *
 * Handles events:
 *   start          → swap optimistic user bubble with persisted one + spawn streaming assistant bubble
 *   token          → append delta to streaming assistant bubble
 *   memories_saved → refresh sidebar + flash newly extracted memory chips
 *   done           → replace streaming bubble with persisted assistant message
 *   error          → toast the error detail
 */
export function useChatStream({ sessionId, setSessionId, setMessages, loadMemories, loadSessions, setJustSavedIds }) {
  return useCallback(async (text) => {
    const tempUserId = `temp-u-${Date.now()}`;
    const tempAsstId = `temp-a-${Date.now()}`;
    setMessages((m) => [...m, { id: tempUserId, role: "user", content: text, used_memory_ids: [], saved_memory_ids: [] }]);

    let asstStreamed = "";
    let userMessageId = null;

    try {
      // Mint short-lived stream token (Bearer auth)
      const { data: tk } = await api.post("/chat/stream-token");

      const res = await fetch(`${API_BASE}/chat/stream?token=${encodeURIComponent(tk.token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message: text, session_id: sessionId }),
      });
      if (!res.ok || !res.body) throw new Error(`stream failed: ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";

      const handleEvent = (event, dataStr) => {
        let data;
        try { data = JSON.parse(dataStr); } catch { return; }
        if (event === "start") {
          setSessionId(data.session_id);
          userMessageId = data.user_message.id;
          const usedIds = (data.used_memories || []).map((m) => m.id);
          setMessages((m) => {
            const without = m.filter((x) => x.id !== tempUserId);
            return [
              ...without,
              data.user_message,
              { id: tempAsstId, role: "assistant", content: "", used_memory_ids: usedIds, saved_memory_ids: [], streaming: true },
            ];
          });
        } else if (event === "token") {
          asstStreamed += data.delta || "";
          setMessages((m) => m.map((x) => (x.id === tempAsstId ? { ...x, content: asstStreamed } : x)));
        } else if (event === "memories_saved") {
          const savedIds = (data.saved_memories || []).map((x) => x.id);
          // Flash newly-saved chips in the sidebar
          setJustSavedIds(savedIds);
          setTimeout(() => setJustSavedIds([]), 2400);
          // Backfill the user message with saved_memory_ids
          if (userMessageId) {
            setMessages((m) => m.map((x) => (x.id === userMessageId ? { ...x, saved_memory_ids: savedIds } : x)));
          }
          loadMemories();
          toast.success(`Saved ${savedIds.length} new memor${savedIds.length === 1 ? "y" : "ies"}`);
        } else if (event === "done") {
          setMessages((m) => m.map((x) => (x.id === tempAsstId ? { ...data.assistant_message, streaming: false } : x)));
        } else if (event === "error") {
          toast.error(data.detail || "Stream error");
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const raw = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const lines = raw.split("\n");
          let event = "message";
          let dataStr = "";
          for (const l of lines) {
            if (l.startsWith("event:")) event = l.slice(6).trim();
            else if (l.startsWith("data:")) dataStr += l.slice(5).trim();
          }
          if (dataStr) handleEvent(event, dataStr);
        }
      }
      await loadSessions();
    } catch (err) {
      toast.error(err?.message || "Chat failed");
      setMessages((m) => m.filter((x) => x.id !== tempUserId && x.id !== tempAsstId));
    }
  }, [sessionId, setSessionId, setMessages, loadMemories, loadSessions, setJustSavedIds]);
}
