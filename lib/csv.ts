export type FieldBookRow = Record<string, string>;

export type ParsedFieldBook = {
  headers: string[];
  fidKey: string | null;
  byFid: Map<number, FieldBookRow>;
  rowCount: number;
};

/** Parse RFC-4180 CSV text handling quoted cells, commas, and CRLF/LF newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const cleaned = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (cleaned[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (inQuotes) throw new Error("Invalid CSV");
  row.push(cell);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

export function parseFieldBook(text: string): ParsedFieldBook {
  const grid = parseCsv(text);
  if (grid.length < 2) throw new Error("Empty CSV");
  const headers = grid[0].map((h) => h.trim());
  const fidIndex = headers.findIndex((h) => h.toLowerCase() === "fid");
  if (fidIndex < 0 || headers.some(h => !h) || new Set(headers.map(h => h.toLowerCase())).size !== headers.length) throw new Error("Invalid headers");
  const fidKey = headers[fidIndex];
  const byFid = new Map<number, FieldBookRow>();

  for (let r = 1; r < grid.length; r++) {
    const line = grid[r];
    const obj: FieldBookRow = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (["row", "col"].includes(key.toLowerCase())) continue;
      obj[key] = line[c] ?? "";
    }
    const rawFid = (line[fidIndex] ?? "").trim();
    const fidNum = Number(rawFid);
    if (!/^\d+$/.test(rawFid) || !Number.isSafeInteger(fidNum) || fidNum < 1 || byFid.has(fidNum) || line.length > headers.length) {
      throw new Error("Invalid field book");
    }
    byFid.set(fidNum, obj);
  }

  return { headers, fidKey, byFid, rowCount: byFid.size };
}

export function csvCell(value: unknown): string {
  if (value == null) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function buildFieldBookTemplate(
  features: Array<{ fid: number; row: number; col: number; extra?: Record<string, string | number | null> }>,
): string {
  const extraKeys: string[] = [];
  const seen = new Set<string>(["fid", "row", "col"]);
  for (const f of features) {
    if (!f.extra) continue;
    for (const k of Object.keys(f.extra)) {
      const kl = k.toLowerCase();
      if (!seen.has(kl) && !seen.has(k)) {
        seen.add(k);
        extraKeys.push(k);
      }
    }
  }
  const cols = extraKeys.length ? ["fid", "row", "col", ...extraKeys] : ["fid", "row", "col", "name", "genotype", "treatment"];
  const lines = [cols.map(csvCell).join(",")];
  for (const f of features) {
    const values = cols.map((c) => {
      if (c === "fid") return f.fid;
      if (c === "row") return f.row;
      if (c === "col") return f.col;
      return f.extra?.[c] ?? "";
    });
    lines.push(values.map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}
