<p align="center">
  <img src="docs/images/icon.png" width="96" height="96" alt="">
</p>

<h1 align="center">jlcpcb-skill-mcp</h1>

<p align="center">
  KiCad 보드에 쓸 JLCPCB/LCSC 부품을 <b>조립 비용</b>까지 따져서 골라 줍니다.<br>
  MCP 서버, 명령줄 도구, 에이전트 스킬이 한 프로그램에 들어 있습니다.
</p>

<p align="center">
  <a href="README.md">English</a> · <b>한국어</b> · <a href="https://hulryung.github.io/jlcpcb-skill-mcp/">문서 사이트</a>
</p>

![KiCad 회로도에서 비용이 계산된 JLCPCB BOM을 만드는 모습](docs/demo.gif)

## 빠른 시작

Node.js 18 이상이 필요합니다.

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup
```

이 명령 하나로 컴퓨터에 설치된 AI 코딩 도구마다 MCP 서버를 등록하고 부품 선정 스킬을 설치합니다. 도구를 다시 시작하고 보드 폴더를 연 뒤 이렇게 요청하세요.

> 이 보드에 쓸 JLCPCB 부품 골라줘, 20장.

BOM 줄마다 LCSC 번호, 등급, 재고, 주문 수량 기준 단가가 나오고, 로딩 수수료를 포함한 비용과 직접 확인이 필요한 줄 목록이 함께 나옵니다.

AI 도구 없이 셸에서도 같은 프로그램을 쓸 수 있습니다.

```bash
npx -y github:hulryung/jlcpcb-skill-mcp suggest ~/dev/my-board --qty 20
```

## 무엇을 해 주나

검색창이 아니라 부품 *선정*을 자동화합니다.

- **가격보다 등급이 먼저입니다.** Basic, Preferred, Extended 순으로 고릅니다. Extended 부품은 종류마다 로딩 수수료 $3가 한 번 붙기 때문입니다.
- **주문을 버티는 재고.** 재고가 생산 필요량의 5배를 넘는지 확인합니다. 데이터 소스가 재고 수치를 주지 않은 부품은 0이 아니라 *unknown*으로 표시합니다.
- **실제로 낼 가격.** 주문 수량이 해당하는 가격 구간의 단가로 계산합니다.
- **KiCad 파일을 직접 읽습니다.** KiCad 6~10의 `.kicad_sch`(계층 시트 포함), BOM CSV, DNP 표시, 이미 지정된 LCSC 필드, KiCad 10 설계 변형을 처리합니다.
- **확신이 없으면 알려 줍니다.** 텍스트로만 매칭된 IC나 커넥터는 승인하지 않고 `needs_review`로 표시합니다.
- **고른 부품을 바로 쓸 수 있게 합니다.** 심볼, 풋프린트, 3D 모델을 프로젝트의 KiCad 라이브러리에 넣고 핀과 패드 번호를 비교합니다.

![등급과 로딩 수수료: basic $0, preferred는 Economic PCBA에서 $0, extended는 부품 종류당 $3](docs/images/tiers.svg)

## 동작 방식

![다섯 단계: 분석, 추천, 검토, 비용, 가져오기](docs/images/workflow.svg)

![한 프로그램이 MCP와 셸 양쪽에서 호출되고, KiCad 프로젝트를 읽고, 부품 데이터를 조회하고, kicad-lcsc-manager 가져오기 엔진을 실행한다](docs/images/how-it-works.svg)

실제 Claude Code 세션에서는 요청 한 줄이 스킬과 도구를 끝까지 움직입니다(0.2 버전 녹화).

![Claude Code 세션에서 플러그인으로 부품을 고르는 모습](docs/demo-claude.gif)

## 설치

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup                  # 감지된 모든 도구
npx -y github:hulryung/jlcpcb-skill-mcp setup cursor codex     # 지정한 도구만
npx -y github:hulryung/jlcpcb-skill-mcp setup --dry-run        # 무엇이 바뀔지 미리 보기
npx -y github:hulryung/jlcpcb-skill-mcp setup --list           # 지원 도구와 파일 위치
npx -y github:hulryung/jlcpcb-skill-mcp setup --remove         # 제거
npx -y github:hulryung/jlcpcb-skill-mcp doctor                 # 설치 상태 점검
```

![setup --dry-run과 doctor](docs/demo-setup.gif)

`setup`은 도구마다 그 도구의 형식으로 설정을 씁니다. 기존 항목은 그대로 두고, 수정하는 파일은 처음 한 번 `.bak`으로 백업합니다. `~/.local/share/jlcpcb-parts-mcp`에 사본도 설치하므로 서버가 오프라인에서도 바로 시작됩니다. 업데이트하려면 다시 실행하면 됩니다.

### 지원 도구

| 도구 | `setup` id | MCP 서버 등록 위치 | 스킬 설치 위치 |
|---|---|---|---|
| Claude Code | `claude` | `claude mcp add` (또는 아래 플러그인) | `~/.claude/skills` |
| OpenAI Codex (CLI, IDE) | `codex` | `~/.codex/config.toml` | `~/.agents/skills` |
| Cursor | `cursor` | `~/.cursor/mcp.json` | `~/.cursor/skills` |
| GitHub Copilot (CLI, VS Code) | `copilot` | `~/.copilot/mcp-config.json` | `~/.copilot/skills` |
| Google Antigravity (`agy`, 앱, IDE) | `antigravity` | `~/.gemini/config/mcp_config.json` | `~/.gemini/config/skills` |
| Gemini CLI | `gemini` | `~/.gemini/settings.json` | `~/.gemini/skills` |
| OpenCode | `opencode` | `~/.config/opencode/opencode.json` | `~/.config/opencode/skills` |
| Devin (데스크톱, CLI) | `devin` | `~/.config/devin/mcp_config.json` | `~/.config/devin/skills` |
| Cline (CLI) | `cline` | `~/.cline/data/settings/cline_mcp_settings.json` | `~/.cline/skills` |
| Zed | `zed` | `settings.json`에 넣을 내용을 출력 | `~/.agents/skills` |
| Claude Desktop | `claude-desktop` | `claude_desktop_config.json` | 없음 |
| Windsurf (구 파일) | `windsurf` | `~/.codeium/windsurf/mcp_config.json` | 없음 |
| VS Code 워크스페이스 (구 파일) | `vscode` | `.vscode/mcp.json`, 프로젝트 범위 | `.github/skills` |

위 위치는 2026년 12월 기준 각 도구의 문서를 따릅니다. 올해 바뀐 것은 세 가지입니다.

- **Antigravity**는 Gemini CLI가 쓰던 `settings.json`이 아니라 자체 `mcp_config.json`에 서버를 둡니다.
- **VS Code**는 이제 Copilot 파일(`~/.copilot/mcp-config.json`, 워크스페이스의 `.mcp.json`)을 읽습니다. `.vscode/mcp.json`은 Local 하네스용인데, VS Code 문서에 2027년 2월 제거 예정으로 나와 있습니다. `copilot`을 쓰세요.
- **Windsurf**는 문서상 Devin Desktop이 되었고 Devin의 파일을 읽습니다. `devin`을 쓰세요. `windsurf` id는 아직 옮기지 않은 설치를 위해 예전 파일에 씁니다.

스킬 기능이 없는 도구도 선정 규칙을 받습니다. 서버가 같은 내용을 MCP 프롬프트 `pick_parts`와 리소스 `jlcpcb://guide/part-selection`으로 제공합니다.

### 팀과 공유하기

보드 저장소에 설정을 커밋하면 저장소를 여는 사람 모두가 서버와 스킬을 쓰게 됩니다.

```bash
cd ~/dev/my-board
npx -y github:hulryung/jlcpcb-skill-mcp setup all --scope project
```

`.mcp.json`(Claude Code, Copilot), `.cursor/mcp.json`, `.codex/config.toml`, `.agents/mcp_config.json`(Antigravity), `.gemini/settings.json`, `opencode.json`, `.devin/mcp_config.json`이 만들어지고, 스킬은 `.agents/skills`, `.claude/skills`, `.github/skills`, `.cline/skills`에 들어갑니다. 프로젝트 파일은 `npx -y github:hulryung/jlcpcb-skill-mcp`로 서버를 시작하므로 특정 컴퓨터의 경로가 들어가지 않습니다. 파일을 줄이려면 `all` 대신 쓸 도구 이름을 적으세요.

### 다른 설치 방법

**Claude Code 플러그인** (스킬과 MCP 서버, `/plugin` 메뉴에서 업데이트):

```
/plugin marketplace add hulryung/jlcpcb-skill-mcp
/plugin install jlcpcb-parts@jlcpcb-tools
```

플러그인과 `setup claude` 중 하나만 쓰세요. 둘 다 쓰면 같은 도구가 두 번 보일 수 있습니다.

**Gemini CLI 확장** (Antigravity에서는 `agy plugin import gemini`로 가져옵니다):

```bash
gemini extensions install https://github.com/hulryung/jlcpcb-skill-mcp
```

**직접 등록, 모든 MCP 클라이언트.** 평범한 stdio 서버입니다.

```json
{
  "mcpServers": {
    "jlcpcb-parts": { "command": "npx", "args": ["-y", "github:hulryung/jlcpcb-skill-mcp"] }
  }
}
```

**체크아웃에서:** `npm install && npm run build` 후 `node dist/index.js setup`을 실행하면 그 체크아웃이 등록됩니다.

## 명령줄에서 쓰기

모든 도구가 명령으로도 제공됩니다. 셸만 있는 에이전트도, 사람도 쓸 수 있습니다.

```bash
jlcpcb-parts suggest ~/dev/my-board --qty 50          # BOM 전체 추천과 비용
jlcpcb-parts suggest board.kicad_sch --qty 50 --json  # MCP 도구가 돌려주는 JSON 그대로
jlcpcb-parts analyze ~/dev/my-board --variant Lite    # KiCad 10 변형 하나의 BOM
jlcpcb-parts passives resistor 10k --package 0603
jlcpcb-parts search "USB-C 16pin" --tier basic
jlcpcb-parts part C25804
jlcpcb-parts alternatives C51118
jlcpcb-parts cost C25804:4 C14663:3 C51118 --qty 10
jlcpcb-parts import C25804 C7593 --project ~/dev/my-board
jlcpcb-parts guide                                    # 부품 선정 규칙
```

`jlcpcb-parts`는 `npx -y github:hulryung/jlcpcb-skill-mcp`를 줄여 쓴 것입니다. 인자 없이 실행하면 같은 명령이 MCP 서버가 됩니다. 경로에는 `.kicad_sch`, BOM `.csv`, `.kicad_pro`, 프로젝트 폴더를 줄 수 있습니다.

터미널에서는 정렬된 표와 색으로 출력합니다. 파일로 보내거나 에이전트가 읽을 때는 기존처럼 Markdown입니다(`JLCPCB_PLAIN=1`이면 항상 Markdown, `NO_COLOR`도 따릅니다).

## KiCad와 함께 쓰기

KiCad는 MCP 클라이언트가 아니므로 AI 도구를 KiCad 옆에 두고 씁니다. 도구에서 보드 폴더를 열고 부품을 골라 달라고 하면 됩니다. LCSC 필드를 회로도에 써 달라고 하면 파일을 수정해 줍니다. **회로도를 수정한 뒤에는 KiCad에서 F8(회로도에서 PCB 업데이트)을 누르세요.** 계층 설계는 루트 시트나 프로젝트 폴더를 넘기면 하위 시트를 따라갑니다.

![KiCad 10 설계 변형을 분석하고 부품을 프로젝트 라이브러리로 가져오는 모습](docs/demo-kicad.gif)

### KiCad 10 설계 변형

KiCad 10 회로도는 변형(variant)을 정의할 수 있습니다. 같은 보드에 다른 부품을 실장하는 빌드입니다. `analyze_kicad`는 찾은 변형 이름을 알려 줍니다. `variant`(명령줄은 `--variant Lite`)로 하나를 지정하면 그 빌드의 DNP 표시, BOM 포함 여부, 값이나 LCSC 번호 같은 필드 변경을 반영한 BOM이 나옵니다. 지정하지 않으면 기본 설계입니다. 결과는 KiCad의 `kicad-cli sch export bom --variant`와 일치합니다.

### 부품을 프로젝트로 가져오기

`import_part_to_kicad`(명령줄은 `jlcpcb-parts import`)는 부품의 심볼, 풋프린트, 3D 모델(STEP과 WRL)을 받아 프로젝트의 `libs/lcsc/` 아래에 쓰고, 프로젝트의 `sym-lib-table`과 `fp-lib-table`에 라이브러리를 등록합니다.

- **없는 것만 추가합니다.** 이전에 가져온 부품은 `already_present`로 표시하고, 그 뒤에 수정한 내용을 포함해 심볼과 풋프린트를 그대로 둡니다. 교체하려면 `overwrite`를 주세요.
- **결과를 검사합니다.** 부품마다 핀과 패드 번호 비교("33 pins, 33 pads")와 엔진의 경고(패드 없는 핀, 3D 모델 없음 등)가 함께 나옵니다.
- **KiCad 플러그인과 같은 경로를 씁니다.** 실제 작업은 [kicad-lcsc-manager](https://github.com/hulryung/kicad-lcsc-manager) 0.11 이상을 창 없이 실행해 처리합니다. 여기서 가져온 부품과 플러그인 창에서 가져온 부품이 같은 라이브러리에 들어갑니다.

필요한 것:

- kicad-lcsc-manager 플러그인. KiCad의 플러그인 및 콘텐츠 관리자에서 설치하세요. 설치된 KiCad 버전의 플러그인 폴더, 이 저장소 옆의 체크아웃, `KICAD_LCSC_MANAGER`가 가리키는 곳에서 찾습니다.
- Python 3. `PATH`에 있는 것을 쓰고, 없으면 KiCad에 포함된 인터프리터를 씁니다(`JLCPCB_PYTHON`으로 지정 가능).
- `.kicad_pro` 파일이 있는 프로젝트.

`jlcpcb-parts doctor`가 찾은 엔진과 Python을 알려 줍니다.

## MCP 도구, 프롬프트, 리소스

| 도구 | 용도 |
|---|---|
| `search_parts` | 자유 텍스트 검색 (패키지, 등급, 최소 재고 필터) |
| `search_passives` | 저항·커패시터 값 검색. `"10k"`, `"4k7"`, `"100nF"` 표기를 이해 |
| `get_part` | LCSC 번호로 상세 조회 (가격 구간, 속성) |
| `find_alternatives` | 같은 사양의 대체품을 등급, 재고, 가격 순으로 |
| `analyze_kicad` | `.kicad_sch`나 BOM CSV를 BOM 줄로 묶음. DNP, LCSC 필드, 변형 반영 |
| `suggest_bom_parts` | BOM 전체 매칭, 순위, 비용 (핵심 도구) |
| `estimate_assembly_cost` | 고른 부품 목록의 부품비와 로딩 수수료 |
| `import_part_to_kicad` | 심볼, 풋프린트, 3D 모델을 KiCad 프로젝트 라이브러리로 |

| 프롬프트·리소스 | 용도 |
|---|---|
| 프롬프트 `pick_parts` (`path`, `board_qty`) | 선정 과정 전체를 담은 요청. MCP 프롬프트를 보여 주는 클라이언트에서는 슬래시 명령 |
| 프롬프트 `find_substitute` (`lcsc`, `reason`) | 부품 하나를 더 싸게 조립되거나 재고가 넉넉한 것으로 교체 |
| 리소스 `jlcpcb://guide/part-selection` | 스킬이 없는 클라이언트를 위한 선정 규칙 |
| 리소스 `jlcpcb://guide/heuristics` | Economic과 Standard PCBA, E 시리즈 대체, 디레이팅 |

- **기본은 읽기 전용.** 조회 도구는 모두 읽기 전용으로 표시되어, 지원하는 클라이언트는 확인 없이 실행할 수 있습니다. 파일을 쓰는 것은 `import_part_to_kicad`뿐입니다.
- **구조화된 출력.** 도구마다 출력 스키마를 선언하고, 결과를 텍스트(요약 한 줄과 JSON)와 `structuredContent` 양쪽으로 돌려줍니다. 클라이언트가 둘 다 보여 줘서 텍스트만 원하면 서버 환경 변수에 `JLCPCB_STRUCTURED_OUTPUT=0`을 주세요.
- **큰 BOM에 맞춘 크기.** `suggest_bom_parts`는 BOM 줄당 약 0.5 kB의 간결한 형식으로 답합니다. 모든 후보와 점수, 이유가 필요하면 `detail: "full"`을 주세요.
- **경로.** 절대 경로는 항상 동작합니다. 상대 경로는 서버의 작업 폴더, `$JLCPCB_PROJECT_DIR`, 클라이언트가 알려 주는 워크스페이스 루트 순으로 찾습니다. 도구마다 MCP 서버를 시작하는 폴더가 다르기 때문입니다.

## 부품 데이터

기본으로는 tscircuit의 공개 [jlcsearch](https://github.com/tscircuit/jlcsearch) API를 조회하며 설정할 것이 없습니다. 대안이 두 가지 있습니다.

<details>
<summary><b>Cloudflare D1 호스팅 카탈로그</b> (다운로드 없음)</summary>

[Cloudflare Worker](worker/)가 재고가 있는 JLCPCB 카탈로그 전체(약 69만 3천 개)를 제공합니다. 설치할 때 서버가 이쪽을 보게 하세요.

```bash
npx -y github:hulryung/jlcpcb-skill-mcp setup --api-url https://jlcpcb-parts-api.dkkang7484.workers.dev
```

서버 환경 변수에 `JLCPCB_API_URL`을 주는 것과 같습니다. KiCad 파일 도구는 그대로 로컬에서 돌고 부품 데이터만 D1에서 옵니다. `get_part`는 최신 재고와 preferred 등급을 위해 jlcsearch를 실시간 조회합니다. 직접 배포하려면 `npm run build:d1-db`를 실행하고 [worker/README.md](worker/README.md)를 따르세요. D1 무료 플랜에 들어갑니다(500 MB 중 약 330 MB).

</details>

<details>
<summary><b>로컬 부품 데이터베이스</b> (카탈로그 전체를 오프라인 검색)</summary>

```bash
npm run db:update      # 약 830 MB를 받아 ~/.cache/jlcpcb-parts/에 약 4.9 GB로 풉니다
```

`unzip` 명령과 Node 22 이상(내장 `node:sqlite`)이 필요합니다. 서버는 시작할 때 데이터베이스를 찾아 하이브리드 모드로 전환합니다. 검색은 카탈로그 전체를 오프라인으로 하고, `get_part`는 최신 재고와 preferred 등급을 위해 여전히 실시간 API를 씁니다. 받는 파일은 [bouni/kicad-jlcpcb-tools](https://github.com/bouni/kicad-jlcpcb-tools)가 매일 다시 만드는 스냅샷이라, 마지막 실시간 확인 전까지 재고 수치는 근사값입니다.

- 7일이 지나면 갱신합니다(`npm run db:update -- --force`로 강제).
- `JLCPCB_PARTS_DB=/path/to/parts-fts5.db`로 위치를 바꿀 수 있습니다.
- 카탈로그는 Basic과 Extended만 구분합니다. Preferred Extended 여부는 `get_part`의 실시간 API에서 옵니다.

</details>

## 선정 규칙

1. **필수 조건.** 재고가 없는 부품은 제외합니다. 저항은 ±0.5%, 커패시턴스는 ±5% 안에서 값이 맞아야 합니다. 패키지가 맞아야 합니다. 수동 소자는 정확히, IC는 접두어 일치까지 허용하되 검토 표시를 붙입니다. 허용 오차는 요청한 것 이상으로 좁아야 합니다.
2. **점수.** 등급(basic +100, preferred +60, extended +0), 재고 충분도(+25와 깊이 보너스), 가격(+15), 허용 오차(+3) 순입니다.
3. **비용.** 로딩 수수료는 extended 부품 종류당 한 번만 셉니다. 여러 줄이 같은 부품을 써도 마찬가지입니다.

부품 종류별 지침과 출력 형식을 포함한 전체 원칙은 [skills/jlcpcb-parts](skills/jlcpcb-parts/SKILL.md) 스킬에 있습니다.

## 한계

- jlcsearch는 JLCPCB 데이터의 **비공식** 미러입니다. 재고와 가격은 스냅샷입니다. **주문 직전에 `get_part`로 부품마다 다시 확인하세요.**
- 현재 미러는 흔한 Basic 수동 소자를 포함해 많은 부품의 재고 수치를 주지 않습니다. 이런 부품은 제외하지 않고 *stock unknown*으로 표시합니다. JLCPCB에서 확인하세요.
- IC와 커넥터의 텍스트 매칭은 편의 기능입니다. MPN과 데이터시트를 확인하세요. `needs_review`가 그 신호입니다.
- KiCad 6~10 회로도와 일반적인 BOM CSV를 지원합니다. 계층에서 여러 번 쓰인 시트는 쓰인 횟수만큼, 각 인스턴스의 참조 번호로 셉니다. 이 정보가 없는 KiCad 6 파일은 한 번만 세고 경고를 표시합니다.
- 비공식 프로젝트이며 JLCPCB, LCSC와 관계가 없습니다.

## 0.4에서 달라진 것

- **KiCad 10**: KiCad 10이 저장한 회로도와 설계 변형(`variant`, `--variant`)을 지원합니다.
- **가져오기를 kicad-lcsc-manager 0.11, 0.12에 맞춰 다시 만들었습니다.** KiCad가 설치하는 위치에서 플러그인을 찾고, `overwrite`를 주지 않으면 없는 것만 추가하고, 핀·패드 검사와 경고를 알려 주고, `PATH`에 Python이 없으면 KiCad의 Python을 쓰고, 프로젝트 파일이 없는 폴더는 라이브러리를 흩뿌리는 대신 거부합니다.
- **위치가 바뀐 도구**: Google Antigravity, Cline CLI, Zed의 스킬을 설정합니다. VS Code와 Windsurf의 구 파일은 구 파일로 표시했습니다.
- 모든 도구에 **MCP 구조화 출력**을 넣었고, 명령줄은 터미널에서 표로 출력합니다.
- `doctor`가 찾은 가져오기 엔진과 Python을 알려 줍니다.

## 개발

```bash
npm install && npm run build
npm test          # 테스트 (vitest, 네트워크 없음)
npm run demo      # 실시간 엔드투엔드 데모
npm run smoke     # 빌드한 서버의 stdio 스모크 테스트
npm run bundle    # dist-plugin/index.mjs 갱신. 서버를 바꾸면 함께 커밋
```

`dist-plugin/index.mjs`는 커밋해 두는 의존성 없는 번들입니다. `npx github:…`, Claude 플러그인, Gemini 확장이 모두 이 파일을 실행하므로 `src/`를 바꾸면 다시 만들어 커밋해야 합니다. 이 저장소에서 작업하는 코딩 에이전트용 안내는 [AGENTS.md](AGENTS.md)에 있습니다.

- **구조:** `src/kicad`(파서), `src/jlc`(부품 데이터 클라이언트), `src/engine`(순위, 비용), `src/tools`(MCP 도구), `src/cli`(setup, doctor, 명령줄), `skills/`(에이전트 스킬), `worker/`(D1 카탈로그 API).
- **참고 문서:** 모듈 계약은 [CONTRACTS.md](CONTRACTS.md), 실시간 API 조사 내용은 [docs/jlcsearch-api-notes.md](docs/jlcsearch-api-notes.md).
- **자료:** 데모는 [VHS](https://github.com/charmbracelet/vhs) 테이프로 녹화합니다(`vhs docs/demo.tape`, `demo-setup`, `demo-kicad`). 다이어그램은 `python3 scripts/make-diagrams.py docs/images`로 만듭니다.

## 크레딧

- 부품 데이터: [tscircuit/jlcsearch](https://github.com/tscircuit/jlcsearch), 상위 파이프라인 [yaqwsx/jlcparts](https://github.com/yaqwsx/jlcparts).
- 가져오기 엔진: [kicad-lcsc-manager](https://github.com/hulryung/kicad-lcsc-manager).

MIT License
