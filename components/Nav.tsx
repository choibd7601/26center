"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// 변호사 열람 화면(/share/…)에서는 메뉴를 숨긴다
export default function Nav() {
  const path = usePathname();
  if (path?.startsWith("/share/")) return null;
  return (
    <nav className="nav no-print">
      <Link href="/" className="brand">26센터</Link>
      <Link href="/electric">전기요금</Link>
      <Link href="/water">상하수도</Link>
      <Link href="/expense">경비내역서</Link>
      <Link href="/meeting">총회 준비</Link>
      <Link href="/records">집합건물 회의관리</Link>
      <Link href="/owners">소유주 명부</Link>
      <Link href="/residents">입주자 카드</Link>
      <Link href="/collection">미납 법적조치</Link>
    </nav>
  );
}
