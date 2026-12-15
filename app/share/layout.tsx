import type { Metadata } from "next";

// 변호사 열람 화면: 검색에 나오지 않게, 주소(열람 링크)가 다른 사이트로 넘어가지 않게
export const metadata: Metadata = {
  title: "26센터 관리단 미납 사건 자료",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ShareLayout({ children }: { children: React.ReactNode }) {
  return children;
}
