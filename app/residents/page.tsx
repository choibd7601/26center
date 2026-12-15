"use client";

import { useState } from "react";
import { ResidentCards, RosterView } from "@/components/collection/Registry";

// 입주자 카드 (미납 법적조치의 '세대 명부·할인' 탭과 같은 데이터)
export default function ResidentsPage() {
  const [mode, setMode] = useState<"cards" | "table">("cards");
  return (
    <>
      <h1>입주자 카드</h1>
      <div className="cl-tabs reg-tabs no-print">
        <button className={mode === "cards" ? "on" : ""} onClick={() => setMode("cards")}>카드 보기</button>
        <button className={mode === "table" ? "on" : ""} onClick={() => setMode("table")}>표로 편집 (할인 기간·증빙)</button>
      </div>
      {mode === "cards" ? <ResidentCards /> : <RosterView />}
    </>
  );
}
