"use client";

import { useState } from "react";

function maskPhone(phone: string) {
  return phone.replace(/(\d{3})\d{4}(\d{4})/, "$1****$2");
}

export default function LeadPhone({ phone }: { phone: string }) {
  const [revealed, setRevealed] = useState(false);
  const display = revealed ? phone : maskPhone(phone);

  return (
    <button
      type="button"
      className="cursor-pointer border-0 bg-transparent p-0 text-inherit underline decoration-dotted underline-offset-2"
      aria-expanded={revealed}
      aria-label={revealed ? "隐藏完整电话号码" : "点击显示完整电话号码"}
      onClick={() => setRevealed((value) => !value)}
    >
      {display}
    </button>
  );
}
