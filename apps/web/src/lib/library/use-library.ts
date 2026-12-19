"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { watchLibrary } from "./database";
import { failureMessage, type Entry } from "./model";
import { listEntries } from "./storage";

export function useLibrary() {
  const [rows, setRows] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const ticket = useRef(0);
  const refresh = useCallback(() => {
    const current = ++ticket.current;
    listEntries().then(
      (next) => {
        if (current !== ticket.current) return;
        setRows(next);
        setError("");
        setReady(true);
      },
      (e) => {
        if (current !== ticket.current) return;
        setError(failureMessage(e));
      },
    );
  }, []);
  useEffect(() => {
    refresh();
    const stop = watchLibrary(refresh);
    return () => {
      ticket.current++;
      stop();
    };
  }, [refresh]);
  return { rows, ready, error, refresh };
}
