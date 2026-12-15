"use client";

import { OwnerView } from "@/components/collection/Registry";

// 소유주 명부 (미납 법적조치의 '소유주 명부' 탭과 같은 데이터)
export default function OwnersPage() {
  return (
    <>
      <h1>소유주 명부</h1>
      <p className="muted small no-print">호실별 소유주·연락처·주소. 엑셀 붙여넣기로 한 번에 넣을 수 있고, 미납 사건 카드의 ‘명부에서 불러오기’가 이 명부를 씁니다.</p>
      <OwnerView />
    </>
  );
}
