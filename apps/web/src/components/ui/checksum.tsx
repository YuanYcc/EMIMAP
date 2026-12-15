"use client";
import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

export function Checksum({ value, name }: { value: string; name: string }) {
  const code = useRef<HTMLElement>(null);
  const [message, state] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      state("已复制");
    } catch {
      const selection = window.getSelection();
      if (code.current && selection) {
        selection.removeAllRanges();
        const range = document.createRange();
        range.selectNodeContents(code.current);
        selection.addRange(range);
      }
      state("请手动复制");
    }
  }
  return (
    <div className="em-checksum client-check">
      <div>
        <span>SHA-256</span>
        <code ref={code}>{value}</code>
      </div>
      <button
        className="em-icon-btn"
        type="button"
        title="复制 SHA-256"
        aria-label={"复制" + name + "校验值"}
        onClick={() => void copy()}
      >
        {message === "已复制" ? <Check /> : <Copy />}
      </button>
      <small role="status">{message}</small>
    </div>
  );
}
