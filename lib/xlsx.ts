"use client";

// 여러 시트를 .xlsx 로 내려받기
export async function saveXlsx(name: string, sheets: { name: string; grid: string[][] }[]) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.grid);
    ws["!cols"] = (s.grid[0] ?? []).map((h) => ({ wch: Math.max(8, Math.min(30, h.length * 2 + 2)) }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  const data = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

/** 엑셀·CSV 파일을 시트별 표(글자)로 읽는다. 날짜·숫자는 엑셀에 보이는 그대로. */
export async function readXlsx(file: File): Promise<{ name: string; rows: string[][] }[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  return wb.SheetNames.map((name) => ({
    name,
    rows: (XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: false, blankrows: false }) as unknown[][]).map((r) =>
      r.map((v) => String(v ?? "").replace(/[\t\r\n]+/g, " ").trim()),
    ),
  }));
}

/** 시트 표 → 탭으로 구분한 글 (붙여넣기 칸에 그대로 넣을 수 있게) */
export const rowsToTsv = (rows: string[][]) => rows.map((r) => r.join("\t")).join("\n");
