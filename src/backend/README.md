# src/backend/ — 에이전트 서버 (FastAPI)

| 경로 | 역할 | 대응 산출물 |
|------|------|------------|
| `main.py` | 엔드포인트 | D-02 API스펙 |
| `llm.py` | **provider 추상화 — 단일 이탈 지점. 함부로 손대지 않는다** | D-03 시스템정의서 |
| `rag/` | chunk · embed · store · hybrid | D-08 지식베이스설계서 · 코드 D-09 (증분 2) |
| `tools/` | 업무 조회 툴 · PII 마스킹 | D-10 툴스키마정의서 · 코드 D-13 (증분 3) |
| `graph/` | state · nodes · build | D-12 에이전트흐름설계서 · 코드 D-15 (증분 3) |
| `eval/` | dataset.csv · run_eval | Q-02 평가셋정의서 · 하네스 Q-03 · 결과 Q-05 (검수) |

**폴더 하나가 산출물 하나에 대응한다.** 문서 없이 코드부터 채우면 Gate-Check에서 막힌다.
