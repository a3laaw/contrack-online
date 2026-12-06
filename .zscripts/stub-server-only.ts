import { plugin } from "bun";
plugin({
  name: "stub-server-only",
  setup(b) {
    // توافق إصدارات Bun: الصيغة القديمة ({exports}) كسرت الإصدار الحديث —
    // نعيد وحدة فارغة بـ contents إملائية تعمل على الاثنين.
    b.module("server-only", () => ({ contents: "", loader: "js" } as never));
  },
});
