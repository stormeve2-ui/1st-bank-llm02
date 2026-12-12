"""
D-04 LLM 접속 확인 — 1회 호출로 실제 접속을 본다.

    .venv/Scripts/python.exe src/backend/check_llm.py

/health 와 무엇이 다른가:
    /health        설정이 갖춰졌는가        (configured)   <- 틀린 키로도 통과한다
    check_llm.py   실제로 붙어서 답이 오는가 (probe)        <- 이것이 "접속"이다

★ 두 방향을 모두 본다 (G-A0 측정 도구 자기 검증).
    (a) 정상 케이스가 정상으로 판정되는가   현재 키로 호출 -> 성공해야 한다
    (b) 알려진 실패가 실패로 판정되는가     일부러 틀린 키 -> 실패해야 한다

  (b) 가 없으면 "항상 ok 를 돌려주는 판정기"와 구분되지 않는다.
  실제 드라이런에서 나온 측정 도구 오류 3종이 전부 이 한 방향만 본 경우였다.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parents[2] / ".env")
except ImportError:
    pass


def _line(ok: bool, label: str, detail: str = "") -> None:
    print(f"  [{'PASS' if ok else 'FAIL'}] {label}" + (f" - {detail}" if detail else ""))


def main() -> int:
    import llm

    print("\nD-04 LLM 접속 확인")
    print("=" * 62)
    info = llm.info()
    print(f"  provider : {info['provider']}")
    print(f"  model    : {info['model']}")
    print(f"  설정     : {'갖춰짐' if info['configured'] else '미설정 - .env 를 확인한다'}")
    print("-" * 62)

    if not info["configured"]:
        key = "ANTHROPIC_API_KEY" if info["provider"] == "anthropic" else "OLLAMA_BASE_URL"
        print(f"  {key} 가 비어 있다. .env 에 값을 넣고 다시 실행한다.")
        print("  * 키 발급보다 콘솔 지출 한도 설정이 먼저다 (CLAUDE.md Key Management).\n")
        return 2

    # ---- (a) 정상 케이스가 정상으로 판정되는가 -----------------------------
    r = llm.probe()
    _line(r["ok"], "(a) 정상 키 -> 응답", r.get("error") or f"{r.get('elapsedMs')}ms · {r.get('sample')!r}")

    # ---- (b) 알려진 실패가 실패로 판정되는가 -------------------------------
    #   provider 를 알 수 없는 값으로 바꿔 LLMError 경로를 태운다.
    #   키를 망가뜨리지 않으므로 유효한 키에 실패 호출을 쏘지 않는다.
    saved = llm.PROVIDER
    llm.PROVIDER = "__wrong_provider__"
    try:
        bad = llm.probe()
    finally:
        llm.PROVIDER = saved
    _line(not bad["ok"], "(b) 틀린 provider -> 실패", bad.get("error", "실패로 판정되지 않았다"))

    print("=" * 62)
    passed = r["ok"] and not bad["ok"]
    if passed:
        print("  접속 확인 통과 - 양방향 모두 기대대로 판정됐다.\n")
        return 0
    print("  접속 확인 실패.\n")
    print("  먼저 의심할 것")
    print("   1) .env 의 키 값에 공백 · 줄바꿈이 섞였는가")
    print("   2) 콘솔 지출 한도를 0 으로 둬서 호출이 막혔는가 (credit balance)")
    print("   3) LLM_MODEL 이 그 키로 접근 가능한 모델인가\n")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
