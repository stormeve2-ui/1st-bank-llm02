export type MenuItem = { id: string; label: string; path: string; kind: string };

export const menuGroups: { label: string; root: string; items: MenuItem[] }[] = [
  { label: "조회", root: "inquiry", items: [
    { id: "MN-INQ-01", label: "계좌조회", path: "/inquiry/accounts", kind: "HT-1" },
    { id: "MN-INQ-02", label: "거래내역조회", path: "/inquiry/transactions", kind: "HT-1" },
    { id: "MN-INQ-03", label: "거래중지/휴면계좌조회", path: "/inquiry/dormant", kind: "HT-1" },
    { id: "MN-INQ-04", label: "해지계좌 조회", path: "/inquiry/closed", kind: "HT-1" },
    { id: "MN-INQ-05", label: "세금우대한도조회", path: "/inquiry/tax", kind: "HT-1" },
    { id: "MN-INQ-06", label: "기일도래현황", path: "/inquiry/due", kind: "HT-1" },
    { id: "MN-INQ-07", label: "기타조회", path: "/inquiry/rates", kind: "HT-3" },
  ] },
  { label: "이체", root: "transfer", items: [
    { id: "MN-TRF-01", label: "계좌이체", path: "/transfer/account", kind: "HT-2" },
    { id: "MN-TRF-02", label: "이체 결과조회", path: "/transfer/results", kind: "HT-1" },
    { id: "MN-TRF-03", label: "다계좌이체", path: "/transfer/multiple", kind: "HT-2" },
    { id: "MN-TRF-04", label: "예약이체", path: "/transfer/scheduled", kind: "HT-2 · HT-1" },
    { id: "MN-TRF-05", label: "자동이체", path: "/transfer/auto", kind: "HT-1 · HT-5" },
    { id: "MN-TRF-06", label: "기타이체서비스", path: "/transfer/other", kind: "HT-5" },
    { id: "MN-TRF-07", label: "계좌이동/계좌통합관리", path: "/transfer/switch", kind: "HT-5" },
    { id: "MN-TRF-08", label: "착오송금 조회/반환", path: "/transfer/return", kind: "HT-5" },
    { id: "MN-TRF-09", label: "연금계좌이체", path: "/transfer/pension", kind: "HT-5" },
    { id: "MN-TRF-10", label: "간편 에스크로", path: "/transfer/escrow", kind: "HT-5" },
  ] },
  { label: "공과금", root: "bills", items: [
    { id: "MN-BIL-01", label: "My공과금", path: "/bills/my", kind: "HT-1" },
    { id: "MN-BIL-02", label: "지로/생활요금/기타", path: "/bills/02", kind: "HT-2" },
    { id: "MN-BIL-03", label: "지방세", path: "/bills/03", kind: "HT-2" },
    { id: "MN-BIL-04", label: "국세/관세", path: "/bills/04", kind: "HT-2" },
    { id: "MN-BIL-05", label: "범칙금/벌과금", path: "/bills/05", kind: "HT-2" },
    { id: "MN-BIL-06", label: "대학등록금", path: "/bills/06", kind: "HT-2" },
    { id: "MN-BIL-07", label: "4대 보험료", path: "/bills/07", kind: "HT-2" },
    { id: "MN-BIL-08", label: "아파트관리비", path: "/bills/08", kind: "HT-2" },
    { id: "MN-BIL-09", label: "지로/공과금예약납부조회", path: "/bills/09", kind: "HT-1" },
    { id: "MN-BIL-10", label: "지역개발채권", path: "/bills/10", kind: "HT-5" },
  ] },
  { label: "외환", root: "fx", items: [
    { id: "MN-FX-01", label: "환율", path: "/fx/rates", kind: "HT-3" },
    { id: "MN-FX-02", label: "환전지갑", path: "/fx/wallet", kind: "HT-1" },
    { id: "MN-FX-03", label: "외화송금", path: "/fx/remit", kind: "HT-2" },
    { id: "MN-FX-04", label: "외화계좌이체", path: "/fx/transfer", kind: "HT-2" },
    { id: "MN-FX-05", label: "외환매매 예약서비스", path: "/fx/reservation", kind: "HT-5" },
    { id: "MN-FX-07", label: "송금클럽", path: "/fx/club", kind: "HT-5" },
  ] },
  { label: "금융상품", root: "catalog", items: [
    { id: "MN-PRD-01", label: "전체 상품", path: "/catalog/all", kind: "HT-4" },
    { id: "MN-PRD-02", label: "예금", path: "/catalog/deposit", kind: "HT-4" },
    { id: "MN-PRD-03", label: "대출", path: "/catalog/loan", kind: "HT-4" },
    { id: "MN-PRD-05", label: "신탁", path: "/catalog/trust", kind: "HT-4" },
    { id: "MN-PRD-06", label: "퇴직연금/IRP", path: "/catalog/pension", kind: "HT-4" },
    { id: "MN-PRD-08", label: "보험", path: "/catalog/insurance", kind: "HT-4" },
  ] },
  { label: "예금", root: "deposit", items: [
    { id: "MN-DEP-01", label: "상품&가입", path: "/deposit/products", kind: "HT-4 · HT-2" },
    { id: "MN-DEP-02", label: "영업점 취급 상품", path: "/deposit/branch", kind: "HT-4" },
    { id: "MN-DEP-03", label: "추가납부", path: "/deposit/additional", kind: "HT-2" },
    { id: "MN-DEP-04", label: "통장전환", path: "/deposit/conversion", kind: "HT-5" },
    { id: "MN-DEP-05", label: "퍼스트 모임통장", path: "/deposit/group", kind: "HT-5" },
    { id: "MN-DEP-06", label: "계좌해지", path: "/deposit/close", kind: "HT-2" },
    { id: "MN-DEP-07", label: "자동갱신(재예치)", path: "/deposit/renewal", kind: "HT-5" },
    { id: "MN-DEP-08", label: "만기해지방법변경", path: "/deposit/maturity", kind: "HT-5" },
  ] },
  { label: "대출", root: "loan", items: [
    { id: "MN-LON-01", label: "상품&가입", path: "/loan/products", kind: "HT-4 · HT-5" },
    { id: "MN-LON-02", label: "대출계좌조회", path: "/loan/accounts", kind: "HT-1" },
    { id: "MN-LON-03", label: "대출거래내역조회(이자납입내역서)", path: "/loan/transactions", kind: "HT-1" },
    { id: "MN-LON-04", label: "대출조회", path: "/loan/details", kind: "HT-1" },
    { id: "MN-LON-05", label: "대출이율조회", path: "/loan/rates", kind: "HT-1" },
    { id: "MN-LON-06", label: "이자납입", path: "/loan/interest", kind: "HT-2" },
    { id: "MN-LON-07", label: "대출상환(원금)", path: "/loan/repay", kind: "HT-2" },
    { id: "MN-LON-08", label: "신용대출한도증액신청", path: "/loan/08", kind: "HT-5" },
    { id: "MN-LON-09", label: "신용대출한도약정해지", path: "/loan/09", kind: "HT-5" },
    { id: "MN-LON-10", label: "신용대출한도감액", path: "/loan/10", kind: "HT-5" },
    { id: "MN-LON-11", label: "예금담보대출", path: "/loan/11", kind: "HT-5" },
    { id: "MN-LON-12", label: "질권설정예정계좌등록", path: "/loan/12", kind: "HT-5" },
    { id: "MN-LON-13", label: "대출신청결과조회/약정", path: "/loan/13", kind: "HT-1" },
    { id: "MN-LON-14", label: "대출계약철회신청및조회", path: "/loan/14", kind: "HT-5" },
    { id: "MN-LON-15", label: "부동산담보대출전자서명", path: "/loan/15", kind: "HT-5" },
    { id: "MN-LON-16", label: "대출상각채권 채무면제결과조회", path: "/loan/16", kind: "HT-1" },
    { id: "MN-LON-17", label: "금리인하요구권 신청", path: "/loan/17", kind: "HT-5" },
    { id: "MN-LON-18", label: "여신거래안심차단신청", path: "/loan/18", kind: "HT-5" },
    { id: "MN-LON-19", label: "주요통지사항확인", path: "/loan/19", kind: "HT-1" },
  ] },
  { label: "신탁", root: "trust", items: [
    { id: "MN-TRS-01", label: "신탁상품", path: "/trust/01", kind: "HT-4" },
    { id: "MN-TRS-02", label: "특정금전신탁(MMT/CMT)", path: "/trust/02", kind: "HT-4 · HT-2" },
    { id: "MN-TRS-03", label: "연금저축신탁 해지/해지예상조회", path: "/trust/03", kind: "HT-1" },
    { id: "MN-TRS-04", label: "연금저축신탁 연금개시신청/조회", path: "/trust/04", kind: "HT-5" },
    { id: "MN-TRS-10", label: "스튜어드십 코드", path: "/trust/10", kind: "HT-3" },
  ] },
  { label: "마이페이지", root: "my", items: [
    { id: "MN-MY-01", label: "나의금융현황", path: "/my/finance", kind: "HT-1" },
    { id: "MN-MY-02", label: "상품바구니", path: "/my/basket", kind: "HT-1" },
    { id: "MN-MY-03", label: "쿠폰함", path: "/my/coupons", kind: "HT-1" },
    { id: "MN-MY-04", label: "개인정보", path: "/my/profile", kind: "HT-1 · HT-5" },
    { id: "MN-MY-05", label: "증명서발급", path: "/my/certificates", kind: "HT-5 · HT-1" },
    { id: "MN-MY-06", label: "분실/사고 신고", path: "/my/report", kind: "HT-5" },
    { id: "MN-MY-07", label: "우대서비스", path: "/my/benefits", kind: "HT-3" },
    { id: "MN-MY-08", label: "자산관리", path: "/my/assets", kind: "HT-1" },
    { id: "MN-MY-09", label: "뱅킹관리", path: "/my/limits", kind: "HT-1 · HT-5" },
    { id: "MN-MY-10", label: "개인신용정보", path: "/my/credit", kind: "HT-5" },
    { id: "MN-MY-11", label: "본인정보이용 · 제공조회", path: "/my/data", kind: "HT-1" },
    { id: "MN-MY-12", label: "그룹사간 고객정보제공내역조회", path: "/my/group-data", kind: "HT-1" },
  ] },
];

export const menuItems = menuGroups.flatMap((group) => group.items);

/** 화면 유형 (P-06 12절) — 서브메인 카드 · 검색 결과의 꼬리표. 복합 유형은 첫 유형을 쓴다 */
export const kindLabels: Record<string, string> = {
  "HT-1": "조회", "HT-2": "거래(모의)", "HT-3": "공개 정보", "HT-4": "상품", "HT-5": "신청 · 안내",
};
export const kindLabel = (kind: string) => kindLabels[kind.split(" ")[0]] ?? "";

/** 서브메인 머리말 — 그룹 루트(`/inquiry` 등)로 들어왔을 때 보여 주는 소개 문구 */
export const groupIntros: Record<string, string> = {
  inquiry: "보유 계좌 · 거래내역 · 만기 현황과 금리 · 수수료를 조회합니다.",
  transfer: "계좌이체 · 예약이체 · 자동이체 등 이체 서비스를 모았습니다. 모든 거래는 모의 화면입니다.",
  bills: "지로 · 지방세 · 국세 · 4대 보험료 등 공과금을 납부하고 납부 내역을 확인합니다.",
  fx: "환율 조회와 외화송금 · 환전 서비스를 안내합니다.",
  catalog: "예금 · 대출 · 신탁 · 연금 · 보험 상품 정보를 확인합니다. 상품 정보는 가입 권유가 아닙니다.",
  deposit: "예금 상품 정보와 추가납부 · 해지 · 재예치 등 보유 예금 관리 메뉴입니다.",
  loan: "대출 계좌 · 이율 조회와 이자납입 · 상환 등 대출 관리 메뉴입니다.",
  trust: "신탁 상품과 연금저축신탁 관리 메뉴입니다.",
  my: "나의 금융현황 · 개인정보 · 증명서 등 개인 서비스를 모았습니다.",
};

export const groupOf = (root: string) => menuGroups.find((group) => group.root === root);

/** 공백 · 대소문자를 무시한 포함 검사. 검색어가 여러 단어면 모두 포함해야 한다 */
const compact = (text: string) => text.replace(/\s+/g, "").toLowerCase();
export function matches(text: string, term: string) {
  const target = compact(text);
  const words = term.trim().split(/\s+/).filter(Boolean);
  return words.length > 0 && (target.includes(compact(term)) || words.every((word) => target.includes(compact(word))));
}

export function searchMenus(term: string) {
  return menuGroups.flatMap((group) => group.items
    .filter((item) => matches(`${item.label} ${group.label}`, term))
    .map((item) => ({ ...item, group: group.label })));
}
