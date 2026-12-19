# jlcpcb-skill-mcp

[English](README.md) | **한국어** | [📖 문서 사이트](https://hulryung.github.io/jlcpcb-skill-mcp/)

KiCad 회로에서 곧바로 JLCPCB/LCSC 부품을 찾아 **조립 비용까지 고려해 추천**하는 MCP 서버 + CLI + 에이전트 스킬. Claude Code, Codex, Cursor, GitHub Copilot, Gemini CLI, OpenCode, Windsurf 등 MCP를 지원하거나 셸 명령을 실행할 수 있는 도구에서 씁니다.

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup   # 설치된 AI 도구에 서버와 스킬을 등록
```

> 📖 **문서·설치 가이드:** https://hulryung.github.io/jlcpcb-skill-mcp/

단순 검색이 아니라 부품 **선정**을 자동화합니다:

- **Basic > Preferred > Extended 티어 우선** — Extended는 부품 종류당 $3 로딩피가 붙습니다 (Basic 무료, Preferred Extended는 Economic PCBA에서 면제)
- **재고 리스크 평가** — 필요 수량의 5~10배 재고 확보 여부 검사
- **수량별 가격** — 주문 수량 구간의 실제 단가로 계산
- **KiCad 통합** — `.kicad_sch` 회로도/BOM CSV를 직접 파싱해서 LCSC 부품번호로 매칭
- **패키지 통합 힌트** — 같은 값이 0603/0805로 흩어져 있으면 릴 교체 절약 제안

데이터는 [jlcsearch](https://github.com/tscircuit/jlcsearch) (tscircuit)의 공개 API를 사용합니다.

## 데모

명령 하나로 예제 ESP32-C3 보드가 회로도에서 티어·비용이 계산된 BOM으로 (라이브 데이터):

![데모 — 예제 ESP32-C3 보드의 JLCPCB 부품 추천](docs/demo.gif)

그리고 같은 작업을 **실제 Claude Code 세션**에서 — 자연어 한 줄("Search for parts and pick the right ones for this board, for a 20-board production run.")로 스킬+MCP가 끝까지 진행합니다:

![데모 — 플러그인으로 부품을 고르는 실제 Claude Code 세션](docs/demo-claude.gif)

(MP4: [스크립트 데모](docs/demo.mp4) · [세션 데모](docs/demo-claude.mp4). 재녹화는 `vhs docs/demo.tape` / `vhs docs/demo-claude.tape`.)

## 설치

Node.js 18 이상이 필요합니다. 명령 하나로 내 컴퓨터에 설치된 AI 도구를 찾아 MCP 서버**와** 부품 선정 스킬을 함께 등록합니다:

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup
```

설치된 도구를 감지해 도구마다 다른 형식의 설정 파일에 맞게 기록합니다(기존 항목은 유지하고, 수정하는 파일은 처음 한 번 `.bak`으로 백업). 서버 사본은 `~/.local/share/jlcpcb-parts-mcp`에 설치되어 오프라인에서도 즉시 시작합니다. 업데이트는 같은 명령을 다시 실행하면 됩니다. 도구를 재시작한 뒤 이렇게 말하세요:

> 이 회로에 맞는 JLCPCB 부품 골라줘. 20장 기준으로.

도구를 직접 지정하거나, 미리 보거나, 되돌릴 수도 있습니다:

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup cursor codex     # 지정한 도구만
npx -y github:hulryung/jlcpcb-skill-mcp setup --dry-run        # 바뀔 내용만 표시
npx -y github:hulryung/jlcpcb-skill-mcp setup --list           # 지원 도구와 대상 파일 목록
npx -y github:hulryung/jlcpcb-skill-mcp setup --remove         # 등록 해제
npx -y github:hulryung/jlcpcb-skill-mcp doctor                 # 설치 상태와 데이터 소스 점검
```

### 지원 도구

| 도구 | `setup` id | MCP 서버 등록 위치 | 스킬 설치 위치 |
|---|---|---|---|
| Claude Code | `claude` | `claude mcp add` 사용 (또는 아래 플러그인) | `~/.claude/skills` |
| OpenAI Codex (CLI / IDE) | `codex` | `~/.codex/config.toml` | `~/.agents/skills` |
| Cursor | `cursor` | `~/.cursor/mcp.json` | `~/.cursor/skills` |
| GitHub Copilot (CLI, VS Code 에이전트) | `copilot` | `~/.copilot/mcp-config.json` | `~/.copilot/skills` |
| VS Code 워크스페이스 | `vscode` | `.vscode/mcp.json` (프로젝트 범위) | `.github/skills` |
| Gemini CLI | `gemini` | `~/.gemini/settings.json` | `~/.gemini/skills` |
| OpenCode | `opencode` | `~/.config/opencode/opencode.json` | `~/.config/opencode/skills` |
| Windsurf | `windsurf` | `~/.codeium/windsurf/mcp_config.json` | — |
| Devin (데스크톱 / CLI) | `devin` | `~/.config/devin/mcp_config.json` | `~/.config/devin/skills` |
| Claude Desktop | `claude-desktop` | `claude_desktop_config.json` | — |
| Cline, Zed | `cline`, `zed` | 붙여 넣을 설정을 출력 | — |

스킬 기능이 없는 도구도 선정 규칙을 쓸 수 있습니다. 서버가 같은 내용을 MCP 프롬프트 **`pick_parts`**와 리소스 `jlcpcb://guide/part-selection`으로 제공하고, 서버 안내문에도 요약해 둡니다.

위 파일 위치는 2026년 12월 기준 각 도구의 문서를 따릅니다. 내 컴퓨터에서 실제로 건드릴 파일은 `setup --list`로 확인하세요. 설정 파일이 주석이 섞인 JSON이면 `setup`은 파일을 그대로 두고 직접 추가할 항목을 출력합니다.

### 팀과 공유하기 (프로젝트 범위)

보드 저장소에 설정을 커밋해 두면 저장소를 여는 모든 사람이 서버와 스킬을 바로 씁니다:

```bash
cd ~/dev/my-board
npx -y github:hulryung/jlcpcb-skill-mcp setup all --scope project
```

`.mcp.json`(Claude Code, Copilot), `.cursor/mcp.json`, `.codex/config.toml`, `.vscode/mcp.json`, `.gemini/settings.json`, `opencode.json`, `.devin/mcp_config.json`과, 여러 도구가 함께 읽는 스킬 사본 `.agents/skills`(그리고 `.claude/skills`, `.github/skills`)를 만듭니다. 프로젝트 파일은 서버를 `npx -y github:hulryung/jlcpcb-skill-mcp`로 시작하므로 특정 컴퓨터의 경로가 들어가지 않습니다. `all` 대신 도구 이름을 적으면 그 도구만 설정합니다.

### 다른 설치 방법

**Claude Code 플러그인** — 스킬 + MCP, `/plugin` 메뉴에서 업데이트:

```
/plugin marketplace add hulryung/jlcpcb-skill-mcp
/plugin install jlcpcb-parts@jlcpcb-tools
```

**Gemini CLI 확장** — 스킬 + MCP:

```bash
gemini extensions install https://github.com/hulryung/jlcpcb-skill-mcp
```

**직접 등록 (모든 MCP 클라이언트)** — 평범한 stdio 서버입니다:

```json
{
  "mcpServers": {
    "jlcpcb-parts": { "command": "npx", "args": ["-y", "github:hulryung/jlcpcb-skill-mcp"] }
  }
}
```

**체크아웃에서 (개발용)**: `npm install && npm run build` 후 `node dist/index.js setup`을 실행하면 그 체크아웃이 등록됩니다. 이 저장소에 들어 있는 `.mcp.json`, `.claude/skills`, `.agents/skills` 덕분에 이 디렉토리를 Claude Code, Codex, Cursor로 열면 서버와 스킬이 바로 잡힙니다.

## MCP 없이 쓰기 (명령줄)

같은 실행 파일이 CLI이기도 해서, 셸만 쓸 수 있는 에이전트나 사람이 모든 도구를 직접 호출할 수 있습니다:

```bash
jlcpcb-parts suggest ~/dev/my-board --qty 50          # 전체 BOM 추천 + 비용 (Markdown)
jlcpcb-parts suggest board.kicad_sch --qty 50 --json  # MCP 도구가 돌려주는 JSON 그대로
jlcpcb-parts analyze bom.csv
jlcpcb-parts passives resistor 10k --package 0603
jlcpcb-parts search "USB-C 16pin" --tier basic
jlcpcb-parts part C25804
jlcpcb-parts alternatives C51118
jlcpcb-parts cost C25804:4 C14663:3 C51118 --qty 10
jlcpcb-parts import C25804 C7593 --project ~/dev/my-board
jlcpcb-parts guide                                    # 부품 선정 규칙
```

여기서 `jlcpcb-parts`는 `npx -y github:hulryung/jlcpcb-skill-mcp`를 뜻합니다. 인자 없이 실행하면 같은 명령이 MCP 서버가 됩니다. 경로에는 `.kicad_sch`, BOM `.csv`, `.kicad_pro`, 프로젝트 디렉토리를 모두 쓸 수 있습니다.

## KiCad와 함께 쓰는 흐름

KiCad 자체는 MCP 클라이언트가 아니므로 "KiCad 옆에 AI 도구를 띄워 두는" 방식으로 씁니다. 보드 디렉토리를 도구로 열고 부품을 골라 달라고 하면, 스킬이 `analyze_kicad` → `suggest_bom_parts` → 확인 필요 라인 해결 → 비용 산출 순서로 진행합니다. 회로도에 LCSC 필드를 써 달라고 하면 파일을 직접 수정합니다. **회로도를 수정한 뒤에는 KiCad에서 F8(Update PCB from Schematic)을 누르세요.** 계층 설계는 루트 시트(또는 프로젝트 디렉토리)를 넘기면 하위 시트를 자동으로 따라갑니다.

## 부품 데이터 소스

기본값은 공개 [jlcsearch](https://github.com/tscircuit/jlcsearch) API라 설정할 것이 없습니다. 대안은 두 가지입니다.

**Cloudflare D1 호스팅 카탈로그 API (다운로드 없음).** [Cloudflare Worker](worker/)가 JLCPCB 재고 부품 전체(약 69만 3천 개)를 제공합니다. 설정할 때 주소를 지정하세요:

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup --api-url https://jlcpcb-parts-api.dkkang7484.workers.dev
```

(서버 환경변수 `JLCPCB_API_URL`을 지정하는 것과 같습니다.) KiCad 파일 분석은 로컬에서 돌고 부품 데이터만 D1에서 옵니다. `get_part`는 최신 재고와 preferred 티어를 위해 라이브 jlcsearch를 거칩니다. 직접 배포하려면 `npm run build:d1-db`와 [worker/README.md](worker/README.md)의 절차를 따르세요. D1 **무료 플랜**에 들어갑니다(~330 MB < 500 MB).

**로컬 부품 DB (선택).** **JLCPCB 전체 카탈로그의 로컬 사본**으로 돌릴 수도 있습니다 — rate limit 없음, 서드파티 미러 의존 없음, 완전한 결과(라이브 미러는 일부 조회를 100행으로 자름).

```bash
npm run db:update      # 약 830MB 다운로드, ~/.cache/jlcpcb-parts/에 ~4.9GB로 압축 해제
```

`unzip` CLI와 Node 22 이상(내장 `node:sqlite`)이 필요합니다. 서버가 시작 시 DB를 자동 감지해 **하이브리드 모드**로 전환합니다: 검색은 전체 카탈로그를 오프라인으로 돌리고, `get_part`는 발주 직전 최신 재고와 preferred 티어 확인을 위해 여전히 라이브 API를 호출합니다. 다운로드본은 스냅샷([bouni/kicad-jlcpcb-tools](https://github.com/bouni/kicad-jlcpcb-tools), 매일 재빌드)이라 재고 수치는 그 최종 라이브 확인 전까지 근사값입니다 — 주문 전 반드시 재확인하세요.

- 7일 지나면 갱신 (`npm run db:update -- --force`로 강제).
- `JLCPCB_PARTS_DB=/경로/parts-fts5.db`로 위치 변경.
- 카탈로그 DB는 Basic/Extended만 구분(Preferred 없음)하며, preferred-extended 판정은 `get_part` 시 라이브 API가 담당합니다. Basic 판정은 라이브 데이터와 일치함을 확인했습니다(실제 보드에서 13/13).

## MCP 도구 (8종), 프롬프트, 리소스

| 도구 | 역할 |
|---|---|
| `search_parts` | 자유 텍스트 검색 (패키지·티어·최소재고 필터) |
| `search_passives` | R/C 파라메트릭 검색 — `"10k"`, `"4k7"`, `"100nF"` 표기 인식 |
| `get_part` | LCSC 번호로 상세 조회 (수량별 가격, 속성 포함) |
| `find_alternatives` | 동일 스펙 대체품 탐색 (티어/재고/가격 순 랭킹) |
| `analyze_kicad` | `.kicad_sch` / BOM CSV → BOM 라인 추출 (DNP·LCSC 필드 인식) |
| `suggest_bom_parts` | BOM 전체 일괄 매칭 + 랭킹 + 비용 계산 (핵심 도구) |
| `estimate_assembly_cost` | 선택된 부품 목록의 부품비 + 로딩피 산출 |
| `import_part_to_kicad` | 부품의 심볼+풋프린트+3D 모델을 KiCad 프로젝트 라이브러리에 등록해 바로 배치 가능하게 ([kicad-lcsc-manager](https://github.com/hulryung/kicad-lcsc-manager) + python3 사용) |

조회 도구는 모두 읽기 전용으로 표시되어 있어, 이를 지원하는 클라이언트는 확인 창 없이 실행할 수 있습니다. 파일을 쓰는 도구는 `import_part_to_kicad`뿐입니다. `suggest_bom_parts`는 기본적으로 간결한 형식(BOM 라인당 약 0.5 kB)으로 답해 큰 BOM도 한 번에 들어갑니다. 모든 후보와 점수·사유가 필요하면 `detail: "full"`을 넘기세요.

| 프롬프트 / 리소스 | 역할 |
|---|---|
| 프롬프트 `pick_parts` (`path`, `board_qty`) | 부품 선정 절차 전체를 담은 요청 — MCP 프롬프트를 보여 주는 클라이언트에서는 슬래시 명령으로 나타납니다 |
| 프롬프트 `find_substitute` (`lcsc`, `reason`) | 부품 하나의 더 싸거나 재고가 넉넉한 대체품 찾기 |
| 리소스 `jlcpcb://guide/part-selection` | 선정 규칙(스킬과 같은 내용) — 스킬이 없는 클라이언트용 |
| 리소스 `jlcpcb://guide/heuristics` | 참고 자료: Economic/Standard PCBA 구분, E-시리즈 대체, 디레이팅 |

**경로.** 파일 도구는 `.kicad_sch`, BOM `.csv`, `.kicad_pro`, 프로젝트 디렉토리를 모두 받습니다. 절대 경로는 항상 동작하고, 상대 경로는 서버 작업 디렉토리, `$JLCPCB_PROJECT_DIR`, 클라이언트가 알려 주는 워크스페이스 루트 순으로 찾습니다. 도구마다 MCP 서버를 띄우는 디렉토리가 달라서, 어디서든 "이 저장소의 회로도"가 통하게 하려는 처리입니다.

## 실행 예시 (실제 출력)

예제 회로 `examples/esp32c3-sensor`(ESP32-C3 + AMS1117 + USB-C + 수동부품 15개)를 20장 생산 기준으로:

```bash
npm run demo
```

| Refs | Qty | Value | Pkg | LCSC | Tier | Stock | Unit | Status |
|---|---|---|---|---|---|---|---|---|
| J1 | 1 | USB-C | — | C165948 | extended | 336,394 | $0.16 | preassigned |
| U2 | 1 | AMS1117-3.3 | SOT-223 | C6186 | **basic** | 1,490,681 | $0.15 | preassigned |
| U1 | 1 | ESP32-C3 | QFN-32 | C2838500 | extended | 8,750 | $1.55 | needs_review |
| R1 R2 | 2 | 10k | 0603 | C25804 | **basic** | 37,165,617 | $0.0008 | matched |
| R3 R4 | 2 | 5.1k | 0603 | C23186 | **basic** | 7,571,904 | $0.0009 | matched |
| C1 C2 | 2 | 100nF | 0603 | C14663 | **basic** | 81,299,425 | $0.0022 | matched |
| … | | | | | | | | |

```
Components $39.05 + Loading fees $9.00 (extended 3종 × $3) = $48.05  ($2.40/board)
needs review: U1 (IC 텍스트 매칭 — 풋프린트 확인), SW1 (스위치 텍스트 매칭)
```

(수치는 예시를 기록한 시점의 값입니다.) 수동부품은 전부 basic 파트로 매칭되고, 확신이 부족한 매칭(IC 텍스트 검색, 패키지 prefix 일치)은 자동 승인 대신 `needs_review`로 표시됩니다.

## 부품 선정 규칙 (엔진 + 스킬에 인코딩)

1. **하드 필터**: 재고 0 제외, 저항 ±0.5% / 커패시턴스 ±5% 값 일치, 패키지 일치(수동부품은 정확일치, IC류는 prefix 허용 + 리뷰 flag), 공차 요구치 이하
2. **점수**: 티어(basic +100 / preferred +60 / extended +0) → 재고 적정성(+25 + 심도 보너스) → 가격(+15) → 공차(+3)
3. **비용**: 로딩피는 고유 extended 부품당 1회만 계산 (여러 라인에서 같은 부품 사용 시 중복 없음)

## 한계와 주의

- jlcsearch는 JLCPCB의 **비공식** 미러 데이터입니다. 재고·가격은 스냅샷이므로 **주문 직전 `get_part`로 재확인**하세요.
- 현재 미러가 흔한 Basic 수동부품을 포함한 많은 부품의 재고 수치를 내려 주지 않습니다. 이런 부품은 탈락시키지 않고 **재고 미상**으로 표시합니다(0으로 표시하지 않음). 주문 전에 JLCPCB에서 확인하세요.
- IC/커넥터의 텍스트 매칭은 편의 기능입니다 — MPN과 데이터시트를 반드시 확인하세요 (`needs_review`가 그 신호입니다).
- KiCad 6~9 `.kicad_sch`와 일반적인 BOM CSV 내보내기 형식을 지원합니다.

## 개발

```bash
npm install && npm run build
npm test          # 전체 테스트 (vitest)
npm run demo      # 라이브 E2E 데모
npm run smoke     # 빌드된 서버 stdio 스모크 테스트
npm run bundle    # dist-plugin/index.mjs 갱신 — 서버 코드를 바꾸면 함께 커밋
```

`dist-plugin/index.mjs`는 의존성을 포함해 커밋해 두는 단일 번들로, `npx github:…`, Claude 플러그인, Gemini 확장이 모두 이 파일을 실행합니다. `src/`를 바꾸면 반드시 다시 만들어 커밋하세요. 에이전트용 기여 안내는 [AGENTS.md](AGENTS.md)에 있습니다.

구조: `src/kicad`(파서) · `src/jlc`(API 클라이언트) · `src/engine`(랭킹/비용) · `src/tools`(MCP 도구) · `src/cli`(setup, doctor, 명령줄) · `skills/`(에이전트 스킬) — 모듈 계약은 `CONTRACTS.md`, API 실측 노트는 `docs/jlcsearch-api-notes.md`.

## 크레딧

- 데이터: [tscircuit/jlcsearch](https://github.com/tscircuit/jlcsearch), 원천 데이터 파이프라인 [yaqwsx/jlcparts](https://github.com/yaqwsx/jlcparts)
- JLCPCB/LCSC와 무관한 비공식 프로젝트입니다.

MIT License
