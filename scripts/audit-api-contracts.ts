/**
 * audit-api-contracts.ts — تدقيق عقود الاستجابة بين المسارات والواجهة (الجلسة 42 — م1/3)
 * يقرأ كل استدعاءات apiGet/apiPost في الواجهة مع اسم النوع T والمسار، ثم يقارن
 * المفاتيح العلوية المعلنة في interface T مع المفاتيح العلوية في ok({...}) بمسارها.
 * مخرجاته قائمة انحرافات محتملة تُراجع يدويًا — أداة إبلاغ لا حكم نهائي.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name.startsWith(".")) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (p.endsWith(".ts") || p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const files = walk(SRC);

// 1) واجهات الأنواع: اسم الواجهة → نصها الكامل (حتى الكتل المتشعبة اللاحقة)
const ifaceRe = /export interface (\w+)\s*\{/g;
const interfaces = new Map<string, string>();
for (const f of files) {
  const src = readFileSync(f, "utf8");
  let m: RegExpExecArray | null;
  ifaceRe.lastIndex = 0;
  while ((m = ifaceRe.exec(src))) {
    const name = m[1];
    // التقاط كتل الواجهة بتوازن الأقواس
    let i = ifaceRe.lastIndex - 1, depth = 0, end = -1;
    for (; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end > 0 && !interfaces.has(name)) interfaces.set(name, src.slice(m.index, end + 1));
  }
}

function topLevelKeys(ifaceSrc: string): string[] {
  // مفاتيح المستوى الأول فقط: أسطر "  key:" أو "  key?:" بعد تجريد التعليقات
  const body = ifaceSrc
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  const keys: string[] = [];
  let depth = 0;
  for (const line of body.split("\n")) {
    const opens = (line.match(/\{/g) || []).length;
    const closes = (line.match(/\}/g) || []).length;
    if (depth === 1) {
      const km = line.match(/^\s*(\w+)(\?)?:/);
      if (km) keys.push(km[1]);
    }
    depth += opens - closes;
    if (depth <= 0 && keys.length) break;
  }
  return keys;
}

// 2) استدعاءات الواجهة: apiGet<T>(`path`) — تُجمَّع (نوع، مسار)
type Call = { type: string; path: string; file: string };
const calls: Call[] = [];
const callRe = /api(?:Get|Post)<([A-Za-z0-9_<>[\]{},\s|"']+)>\(\s*`([^`]+)`/g;
for (const f of files) {
  if (!f.includes("/components/") && !f.includes("/hooks/")) continue;
  const src = readFileSync(f, "utf8");
  let m: RegExpExecArray | null;
  while ((m = callRe.exec(src))) {
    const t = m[1].replace(/\s+/g, " ").trim();
    if (t.includes("<")) continue; // أنواع مركبة معقدة تُراجع يدويًا
    calls.push({ type: t, path: m[2], file: relative(ROOT, f) });
  }
}

// 3) المسارات: مسار الـroute → مفاتيح ok({...}) العلوية
function routePathFor(file: string): string | null {
  const rel = relative(join(SRC, "app", "api"), file).replace(/\\/g, "/");
  if (rel.startsWith("..")) return null;
  let p = rel.replace(/\/route\.ts$/, "");
  p = p.replace(/\[([^\]]+)\]/g, (s) => "{" + s.slice(1, -1) + "}");
  return "/api/" + p;
}

const routeKeys = new Map<string, Set<string>>();
for (const f of files) {
  if (!f.includes(join(SRC, "app", "api")) || !f.endsWith("route.ts")) continue;
  const rp = routePathFor(f);
  if (!rp) continue;
  const src = readFileSync(f, "utf8");
  const keys = new Set<string>();
  // ok({...}) بموازنة الأقواس — المستوى الأول فقط (الإصلاح: كان يكسر على الكائنات المتشعبة)
  const okRe = /ok\(\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = okRe.exec(src))) {
    let i = m.index + m[0].length - 1; // موضع { الأولى
    let depth = 0, end = -1;
    for (; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end < 0) continue;
    const inner = src.slice(m.index + m[0].length - 1, end + 1)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    let d = 0;
    for (const line of inner.split("\n")) {
      const opens = (line.match(/\{/g) || []).length;
      const closes = (line.match(/\}/g) || []).length;
      if (d === 1) {
        const km = line.match(/^\s*(\w+):/) || line.match(/^\s*(\w+),\s*$/); // مسمّى أو اختصار
        if (km) keys.add(km[1]);
      }
      d += opens - closes;
    }
  }
  if (keys.size) routeKeys.set(rp, keys);
}

// 4) المقارنة
const seen = new Set<string>();
const problems: string[] = [];
for (const c of calls) {
  // normalize: أزل query params من المسار
  const base = c.path.split("?")[0].replace(/\$\{[^}]+\}/g, "{id}");
  // أوجد المسار المطابق (أطول بادئة متطابقة)
  let best: string | null = null;
  for (const rp of routeKeys.keys()) {
    const rpn = rp.replace(/\{[^}]+\}/g, "{id}");
    if (base.startsWith(rpn) && (!best || rp.length > best.length)) best = rp;
  }
  if (!best) continue;
  const iface = interfaces.get(c.type);
  if (!iface) continue;
  const ik = topLevelKeys(iface);
  if (!ik.length) continue;
  const rk = routeKeys.get(best)!;
  const key = c.type + "@" + best;
  if (seen.has(key)) continue;
  seen.add(key);
  const missing = ik.filter((k) => !rk.has(k));
  if (missing.length) {
    problems.push(
      `${c.type} (${c.file}) يقرأ من ${best}:\n    الواجهة تعلن: [${ik.join(", ")}]\n    المسار يرجّع:  [${[...rk].sort().join(", ")}]\n    ناقص عند المسار: [${missing.join(", ")}]`
    );
  }
}

console.log("=== انحرافات محتملة بين الواجهة والمسارات (تُراجع يدويًا) ===");
if (problems.length === 0) console.log("لا انحرافات مكتشفة بالفحص الآلي");
for (const p of problems) console.log("- " + p + "\n");
console.log(`فحص ${calls.length} استدعاء واجهة على ${routeKeys.size} مسارًا`);
