# Quy trình dự án với Agent — Team 7 người, chi phí 0 đồng

Dec 6, 2026 · @KEM

## Tóm tắt và nguyên tắc

Dự án đi qua 5 giai đoạn lập kế hoạch, chốt tài liệu tại một điểm hàn cứng, rồi mới chuyển sang thực thi song song trên 7 máy người cộng một máy gatekeeper. Chỉ có một khoản chi là gói agent; mọi công cụ khác dùng gói miễn phí hoặc tự host trên máy sẵn có.

Bảy nguyên tắc áp dụng xuyên suốt:

1. **Tài liệu là nguồn sự thật.** Code làm theo tài liệu; khi code cần khác tài liệu thì sửa tài liệu trước.
2. **Lập kế hoạch xong mới thực thi.** PO/PM chốt bộ tài liệu tại điểm hàn cứng; sau điểm này không ai tự tạo hay sửa tài liệu chính.
3. **Hỏi trước, suy luận sau.** Lần đầu gặp chỗ mơ hồ, agent hỏi người ngay. Chỉ khi người trả lời "không biết" hoặc "không rõ", agent mới so sánh tradeoff và đề xuất. Cách này tiết kiệm token nhất.
4. **Mọi quyết định đều có dấu vết.** Quyết định của PO/PM ghi vào sổ ADR dự án; quyết định của từng thành viên ghi vào sổ ADR của thành viên đó.
5. **Một cửa merge.** Chỉ máy gatekeeper được merge vào nhánh chính; mọi máy khác mở PR.
6. **Được quay lại.** Giai đoạn sau phát hiện lỗi của giai đoạn trước thì quay lại sửa. Trước điểm hàn cứng, việc này làm tự do; sau điểm hàn cứng thì phải qua PO/PM duyệt.
7. **0 đồng ngoài agent.** Chọn công cụ mã nguồn mở hoặc gói miễn phí. Thứ gì cần chạy liên tục (theo dõi lỗi, flag, uptime) đặt trên gói miễn phí của đám mây; công cụ mã nguồn mở chỉ chạy cục bộ khi cần.

## Toàn trình

Quy trình gồm năm giai đoạn lập kế hoạch, kết thúc bằng điểm hàn cứng tài liệu, tiếp theo là năm giai đoạn thực thi.

&#91;embedded content: toàn trình · 5 giai đoạn lập kế hoạch, 5 giai đoạn thực thi\]

Trước điểm hàn cứng, giai đoạn nào cũng có thể quay lại sửa giai đoạn trước. Sau điểm hàn cứng, mọi thay đổi tài liệu phải qua PO/PM, và mọi thay đổi code phải qua gatekeeper.

## Giai đoạn lập kế hoạch

Năm giai đoạn, mỗi giai đoạn có đầu vào, cách xử lý, đầu ra và một cổng thoát kiểm tra được. Chưa qua cổng thì không sang giai đoạn sau; giai đoạn sau phát hiện lỗi thì quay lại sửa giai đoạn trước.

| Giai đoạn | Input | Xử lý | Output | Cổng thoát |
| --- | --- | --- | --- | --- |
| **1. Yêu cầu và brainstorm** | Yêu cầu thô; bối cảnh dự án (ai dùng, vì sao, ràng buộc thời gian và ngân sách) | Agent phân tích nghiệp vụ và sản phẩm → hỏi lại người → nghĩ lại → viết | `PRD.md` (đã gộp vision) | PO/PM duyệt; người ngoài ngành đọc 10 phút là hiểu sản phẩm làm gì |
| **2. Kiến trúc và tech stack** | `PRD.md`; thông tin người cung cấp (kỹ năng team, máy sẵn có, ràng buộc 0 đồng) | Mỗi mảng agent đưa 2–3 phương án kèm tradeoff → người quyết → ghi ADR → viết | `Architecture.md`, `Data.md`, `AI-ML.md` (nếu cần), `Cybersecurity.md`, `QA-Testing.md`, `DevOps-SRE.md` | Mỗi mảng có quyết định ghi trong `PO-PM_ADR.md`; mọi công cụ được chọn đều 0 đồng hoặc là gói agent |
| **3. SRS (FR, NFR)** | `PRD.md` + 6 file của giai đoạn 2 | Phân rã thành FR/NFR, gán mã, viết chi tiết theo module | `SRS.md`, `Modules/<Tên_Module>.md`, `UseCase.md`, `AC.md` | Mỗi tính năng trong PRD có ít nhất một FR; mỗi FR có tiêu chí chấp nhận kiểm thử được |
| **4. Sản phẩm và UX/UI** | `PRD.md`, `SRS.md`, `Modules/*`, `UseCase.md` | Deep research đối thủ (tính năng, NFR, giao diện) → so sánh → đề xuất bổ sung → người duyệt → cập nhật tài liệu | Tài liệu cũ đã cập nhật; `UX-UI.md` (design system, màn hình, luồng); mock data trong `fixtures/` kèm schema | Mỗi màn hình gắn với một use case; mock data qua được kiểm tra schema; không component nào chứa dữ liệu cứng |
| **5. Chốt quy trình và setup** | Toàn bộ tài liệu giai đoạn 1–4 | Chốt cách làm việc, phân module cho từng member, dựng repo, gatekeeper, môi trường, hợp đồng API và schema DB | `AGENTS.md`, `Process.md`, `Ownership.md`, `contracts/`, repo và gatekeeper chạy được | **Điểm hàn cứng:** PO/PM gắn tag `docs-v1.0`; mỗi member mở một PR thử và gatekeeper merge được không xung đột |

### Cấu trúc SRS.md

1. **Giới thiệu**
   - 1.1 Mục đích và người đọc
   - 1.2 Phạm vi sản phẩm: trong phạm vi / ngoài phạm vi
   - 1.3 Ràng buộc chính
2. **Người dùng:** các nhóm người dùng và quyền của từng nhóm.
3. **Yêu cầu chức năng (bảng mapping):** File · Nhóm FR · Mã FR · Số lượng FR · Tóm tắt. Chi tiết nằm trong các file module.
4. **Yêu cầu phi chức năng (viết thật chi tiết):** hiệu năng, bảo mật, khả dụng, khả năng mở rộng, khả năng truy cập, tương thích. Mỗi NFR có con số và cách đo.
5. **Chi tiết các ràng buộc:** kỹ thuật, pháp lý, ngân sách 0 đồng, thời gian.

### Cấu trúc file module

Mỗi file `Modules/<Tên_Module>.md` chứa toàn bộ FR của một module hoặc nhóm tính năng. Mỗi FR gồm:

- **Mã:** ví dụ `FR-AUTH-03`, giữ cố định suốt dự án.
- **Mô tả:** một đến hai câu, từ ngữ đơn giản.
- **Yêu cầu chi tiết:** hành vi, dữ liệu vào/ra, quy tắc nghiệp vụ liên quan, trường hợp lỗi và trường hợp biên.
- **Tiêu chí chấp nhận:** dạng Given/When/Then, mã `AC-AUTH-03.1`, `AC-AUTH-03.2`…
- **Liên kết:** use case liên quan, màn hình trong `UX-UI.md`.

Tiêu chí chấp nhận chỉ viết một lần, trong file module. `UseCase.md` mô tả kịch bản đầu cuối, dùng làm nguồn cho E2E test. `AC.md` là bảng truy vết: Mã AC · loại test (unit / integration / E2E) · file test · trạng thái. Gatekeeper dựa vào bảng này để biết khi nào một FR thật sự xong.

### Quy tắc cho mock data

Mock data nằm trong `fixtures/` và luôn đi kèm schema (Zod hoặc JSON Schema). Component chỉ nhận dữ liệu qua một lớp truy cập dữ liệu, không import fixtures trực tiếp. Ở giai đoạn 5, schema này trở thành hợp đồng chính thức trong `contracts/`. Vì vậy khi ráp backend thật, chỉ cần đổi lớp truy cập dữ liệu, không phải viết lại giao diện.

## Quản lý tài liệu

Sau điểm hàn cứng, mọi tài liệu thuộc một trong ba thư mục với ba mức quyền khác nhau. Agent luôn báo người trước khi tạo tài liệu mới, nêu tradeoff nếu được yêu cầu, và chỉ tạo khi người đồng ý.

```text
AGENTS.md                  # ngắn, chỉ đường tới Project_Docs
Project_Docs/              # PO/PM bàn giao; chỉ sửa khi PO/PM duyệt PR
  PRD.md
  Architecture.md
  Data.md
  AI-ML.md                 # nếu cần
  Cybersecurity.md
  QA-Testing.md
  DevOps-SRE.md
  SRS.md
  Modules/<Ten_Module>.md
  UseCase.md
  AC.md
  UX-UI.md
  Process.md               # cách làm việc + playbook xung đột
  Ownership.md             # module → member, vùng chạm
  PO-PM_ADR.md             # sổ quyết định của PO/PM
Member_Docs/               # chỉ tạo khi nhiều người hoặc nhiều loại agent
  <ten-member>/
    Member_ADR.md          # sổ quyết định của member
    <ghi-chu>.md
Current_Task_Docs/         # tạm thời, nằm trong .gitignore
  <ma-task>/
contracts/                 # hợp đồng API + schema DB dạng code
fixtures/                  # mock data theo schema
```

| Thư mục | Ai được sửa | Khi nào tạo | Vòng đời |
| --- | --- | --- | --- |
| `Project_Docs/` | Chỉ qua PR được PO/PM duyệt; gatekeeper chặn mọi PR chạm thư mục này mà thiếu duyệt | Giai đoạn 1–5 | Viễn viễn, có phiên bản (`docs-v1.0`, `docs-v1.1`…) |
| `Member_Docs/<tên>/` | Chủ thư mục và agent của họ | Khi dự án có nhiều người hoặc nhiều loại agent (ví dụ Antigravity và Claude Code cùng tham gia) | Tồn tại suốt dự án; mỗi member một thư mục con nên không ai ghi đè của ai |
| `Current_Task_Docs/<task>/` | Agent đang làm task đó | Mỗi task | Xóa khi task merge; không commit lên repo |

### Thứ tự agent đọc tài liệu

1. `AGENTS.md`.
2. `Project_Docs/`, bắt đầu từ file module của task và `Ownership.md`.
3. `Member_Docs/` chỉ khi cần. Nếu nội dung ở đây khác `Project_Docs/`, agent dừng lại, nêu tradeoff và hỏi người trước khi dùng.
4. `Current_Task_Docs/` chỉ của task hiện tại. Muốn tái sử dụng thì so với hai thư mục trên, nêu tradeoff và để người quyết.

### Quy tắc hỏi trước

1. Gặp chỗ mơ hồ lần đầu: agent hỏi một câu ngắn, kèm sẵn hai hoặc ba lựa chọn để người chọn nhanh.
2. Người trả lời: agent làm theo và ghi vào sổ ADR tương ứng.
3. Người nói "không biết" hoặc "không rõ": agent mới so sánh tradeoff, đề xuất một phương án, chờ người chốt rồi ghi ADR.

### Sổ quyết định

- `PO-PM_ADR.md` chỉ PO/PM ghi, nên một file duy nhất vẫn không bị xung đột.
- `Member_ADR.md` nằm trong thư mục riêng của từng member.
- Quyết định của member ảnh hưởng tới người khác (đổi hợp đồng, thêm thư viện, đổi quy ước) phải được nâng lên `PO-PM_ADR.md` qua PR.
- Mỗi mục ghi: mã ADR · ngày · người quyết · bối cảnh · lựa chọn · phương án bị loại · hệ quả.

## Giai đoạn thực thi

Sau điểm hàn cứng, leader dựng prototype và thông CI/CD lên production. Từ lúc đó máy của leader nghỉ, chỉ bật khi cần can thiệp. 6 member làm tính năng song song trên máy riêng, và mọi thay đổi đều đi qua máy gatekeeper.

**Hai chế độ chạy, cùng một quy trình.**

- **Chế độ team:** 7 người làm chung một phiên 4–6 giờ, gatekeeper bật suốt phiên. Leader có mặt trong phiên nên duyệt `Project_Docs/` và phân xử xung đột spec ngay, không thành nút cổ chai.
- **Chế độ một người:** bạn chạy nhiều agent cùng lúc ở Claude Code, Antigravity và Codex. Mỗi agent được coi như một member: một worktree, một nhánh, một vùng chạm riêng trong `Ownership.md`, và vẫn mở PR qua gatekeeper.

### Vai trò

| Vai trò | Số lượng | Việc chính | Quyền trên repo |
| --- | --- | --- | --- |
| Leader kiêm PO/PM | 1 người + agent | Lập kế hoạch, dựng prototype và CI/CD, duyệt thay đổi `Project_Docs/`, phân xử xung đột spec | Admin |
| Máy gatekeeper | 1 máy + 1 agent riêng (Codex), bật trong phiên làm việc chung, tắt khi hết phiên | Xếp hàng PR, chạy kiểm tra trên trạng thái đã gộp, merge, deploy, trả PR lỗi về người làm | Tài khoản duy nhất có quyền merge vào `main` |
| Member | 6 người, mỗi người 1–3 agent | Làm module được giao trong `Ownership.md`, mở PR | Mở PR; không merge |

### Các bước

1. **Prototype (leader):** UI chạy bằng mock data từ `fixtures/`, đúng `UX-UI.md`. Mọi tính năng chưa có backend đều nằm sau feature flag.
2. **CI/CD lên production (leader):** pipeline xanh, có URL production, flag bật tắt được. Sau đó bàn giao cho gatekeeper.
3. **Hoàn thiện tính năng (6 member, song song):** mỗi lần làm một lát dọc (vertical slice). Mỗi lát thay mock bằng DB và API thật cho một nhóm FR, theo vòng lặp task bên dưới.
4. **Xử lý xung đột:** diễn ra liên tục tại gatekeeper, không phải một bước riêng ở cuối (xem phần gatekeeper).
5. **Hoàn tất kế hoạch:** mọi dòng trong `AC.md` có test và đang xanh, mọi flag đã bật hoặc đã dọn, NFR trong `SRS.md` đo đạt.
6. **Vận hành:** quan sát, duy trì, tối ưu, cập nhật. Thay đổi lớn quay lại giai đoạn 1 ở dạng rút gọn: sửa PRD trước, rồi SRS, rồi tới code.

### Vòng lặp một task của member

1. Nhận issue trên GitHub, gắn mã FR và vùng chạm (thư mục, bảng DB, endpoint sẽ đụng tới).
2. Tạo git worktree và một Neon branch riêng cho task.
3. Agent đọc `AGENTS.md` → file module → tiêu chí chấp nhận của FR.
4. Viết test từ tiêu chí chấp nhận trước, rồi mới viết code cho đến khi test xanh.
5. Member tự chạy thử trên localhost; cập nhật dòng tương ứng trong `AC.md`.
6. Rebase lên `main` mới nhất, mở PR theo mẫu: mã FR, mã AC, vùng chạm, có migration hay không.
7. Gắn nhãn `ready`. Từ đây gatekeeper tiếp quản; nếu PR bị trả về, member sửa theo log gatekeeper gửi.

## Máy gatekeeper và xử lý xung đột

Gatekeeper gộp ba vai trong một máy miễn phí: merge queue, CI chạy trên trạng thái đã gộp, và người gác cửa `Project_Docs/`. Vai này bắt buộc khi dùng GitHub Free với repo private. Lý do: ở gói này, ruleset chỉ có cho repo public, còn repo private cần gói Pro, Team hoặc Enterprise ([GitHub Docs](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)). Merge queue cũng chỉ có cho repo public của organization hoặc repo private trên Enterprise Cloud ([GitHub Docs](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/merging-a-pull-request-with-a-merge-queue)).

### Cách dựng

- **Máy:** bật trong phiên làm việc chung (thường 4–6 giờ, cả team hoặc nhiều agent của một người chạy cùng lúc) và tắt khi hết phiên. Trong phiên, PR được xử lý ngay khi có nhãn ready nên không dồn về cuối ngày. Có hai cách chạy: (a) máy thật chạy suốt phiên; (b) không cần máy: một workflow GitHub Actions chạy mỗi khi có PR gắn nhãn ready, agent dùng token gói thuê bao của tài khoản gatekeeper. Vì gatekeeper không chạy liên tục, các dịch vụ cần sống 24/7 (theo dõi lỗi, uptime, flag) đặt trên gói miễn phí của đám mây.
- **Quyền:** chỉ tài khoản gatekeeper và leader có quyền ghi. Member có quyền đọc, làm trên fork và mở PR (organization phải bật cho phép fork repo private). Nhờ vậy `main` được bảo vệ bằng quyền truy cập thay cho branch protection.
- **Script:** vòng lặp gatekeeper nằm trong repo (`scripts/gatekeeper/`), dùng `gh` CLI. Nếu máy gatekeeper hỏng, leader chạy đúng script đó trên máy mình.

Về cách (b): Claude Code Action nhận token sinh từ gói Pro, Max, Ultra, Team hoặc Enterprise. Token gắn với gói của người tạo ra nó, nên phải là tài khoản riêng của gatekeeper ([Claude Code Docs](https://code.claude.com/docs/en/github-actions)). Đổi lại, mỗi lần chạy tốn phút Actions trong hạn mức miễn phí (khoảng 2.000 phút/tháng), nên E2E nặng vẫn nên chạy trên máy thật.

### Vòng lặp merge

1. Trong phiên làm việc, gatekeeper xử lý lần lượt, cũ trước mới sau, mọi PR có nhãn `ready`.
2. **Kiểm tra quy tắc:** PR chạm `Project_Docs/` mà chưa có duyệt của PO/PM thì trả về. PR chạm file ngoài vùng chạm đã khai báo cũng trả về.
3. **Rebase** lên `main` mới nhất. Xung đột văn bản nhỏ và nằm trong vùng chạm của PR thì agent gatekeeper tự giải. Các trường hợp khác trả về member.
4. **Chạy kiểm tra trên trạng thái đã gộp:** lint, typecheck, unit, contract (oasdiff), migration lint (Squawk), E2E cho luồng chính, Gitleaks, Semgrep.
5. **Xanh:** merge, deploy với flag mặc định tắt, cập nhật trạng thái trong `AC.md`.
6. **Đỏ:** trả PR về member, kèm log và diff của các PR vừa merge trước đó. Đây là nơi bắt được xung đột logic, loại mà mỗi nhánh đứng riêng đều xanh.
7. Ghi một dòng vào nhật ký merge, sang PR kế tiếp; hết phiên làm việc thì tắt.

### Gatekeeper được làm và không được làm

| Được làm | Không được làm |
| --- | --- |
| Rebase; giải xung đột văn bản tầm thường (import, thứ tự dòng, sinh lại lockfile) | Sửa logic nghiệp vụ của member |
| Chạy kiểm tra, merge, deploy sau flag | Sửa hoặc xóa test để PR xanh |
| Revert ngay commit làm `main` đỏ | Sửa `Project_Docs/` hoặc merge khi thiếu duyệt của PO/PM |
| Trả PR về kèm lý do và log | Tắt bất kỳ bước kiểm tra nào |

### Phòng ngừa trước khi tới gatekeeper

- **Chia việc tránh chạm:** `Ownership.md` giao mỗi module cho một member. Hai task có vùng chạm giao nhau thì làm tuần tự, không làm song song.
- **File nóng** (routes, config, registry) có một chủ duy nhất, hoặc được sinh tự động từ khai báo của từng module.
- **Hợp đồng:** đổi `contracts/` đi làn riêng. PR hợp đồng merge trước, các PR triển khai rebase lên sau; chỉ cho phép thay đổi kiểu bổ sung.
- **Migration:** mỗi lúc chỉ một PR có migration được merge. Đặt tên theo timestamp; theo kiểu expand trước, contract ở lần sau, dùng pgroll.
- **Xung đột spec** (hai yêu cầu trái nhau): không agent nào tự quyết. Gatekeeper gắn nhãn `need-PO` và đánh thức leader; kết quả ghi vào `PO-PM_ADR.md`.

## Bộ công cụ 0 đồng

Mọi mảnh ghép dưới đây đều miễn phí: hoặc là mã nguồn mở chạy cục bộ khi cần, hoặc là gói miễn phí cho phép dùng thương mại. Khoản chi duy nhất là gói agent. Giới hạn gói miễn phí được kiểm tra đến tháng 11–12/2026.

| Ổ cắm | Công cụ 0 đồng | Giới hạn cần biết |
| --- | --- | --- |
| Repo, issue, theo dõi task | GitHub Free cho organization: Issues, Projects | Repo private không có ruleset hay merge queue, nên gatekeeper làm thay |
| CI | Chạy trên máy gatekeeper; GitHub Actions chỉ dùng để deploy | Repo private gói Free có 12 USD compute mỗi tháng, Linux 0,006 USD/phút, tức khoảng 2.000 phút ([DEV](https://dev.to/kalemi/how-github-actions-pricing-works-m0o)). Phí 0,002 USD/phút cho self-hosted runner đã bị hoãn ([GitHub](https://resources.github.com/actions/2026-pricing-changes-for-github-actions/)), cần kiểm tra lại trước khi dựa vào |
| Hosting | Cloudflare Workers + Pages | Workers miễn phí 100.000 request/ngày và cho phép dùng thương mại. Tránh Vercel Hobby vì chỉ cho phép dùng cá nhân, phi thương mại ([Vercel](https://vercel.com/docs/limits/fair-use-guidelines)) |
| Database | Neon Free | Mỗi project có 10 branch, 100 CU-giờ/tháng, 1 GB, tự tắt sau 5 phút không dùng ([Neon](https://neon.com/faqs/free-plan-limits-and-quotas)). Vượt hạn mức thì compute bị treo đến tháng sau. Nên tách một project dev (mỗi member một branch) và một project prod |
| Migration và hợp đồng | pgroll, Squawk, Zod / OpenAPI, oasdiff | Mã nguồn mở |
| Kiểm thử | Vitest, Playwright, fast-check, Stryker | Mã nguồn mở; E2E chạy trên gatekeeper nên không tốn phút CI |
| Bảo mật | Gitleaks, Semgrep CE, OSV-Scanner, Dependabot alerts | Mã nguồn mở hoặc có sẵn trên GitHub |
| Feature flag | OpenFeature với bảng flag trong Neon hoặc Cloudflare KV | Mã nguồn mở |
| Theo dõi lỗi và uptime | Sentry Developer hoặc Rollbar Free; log của Cloudflare; một dịch vụ ping uptime gói miễn phí | Sentry Developer miễn phí nhưng chỉ 1 user và 5.000 lỗi/tháng: gửi cảnh báo vào email chung của nhóm. Rollbar Free công bố 5.000 event/tháng, không giới hạn user |
| Ngữ cảnh cho agent | AGENTS.md, Serena, Playwright MCP, Chrome DevTools MCP, GitHub MCP | Mã nguồn mở |
| Chạy nhiều agent trên một máy | git worktree, tmux, Claude Squad, Vibe Kanban | Mã nguồn mở |

### Khoản chi duy nhất: bộ agent của team

Bộ agent hiện tại đã phủ đủ ba họ model mạnh nhất: Claude (Claude Code), GPT (Codex) và Gemini (Antigravity, có thể chọn chạy cả model Claude, [Flavio Copes](https://flaviocopes.com/antigravity/)). Không cần mua thêm agent nào; việc còn lại là phân vai để mỗi gói làm đúng phần mạnh nhất và để hãng viết khác hãng review.

| Gói | Giá niêm yết / tháng | Vai trong quy trình |
| --- | --- | --- |
| Claude Pro (Claude Code) | 20 USD | Agent code chính: backend, logic nghiệp vụ, viết test từ AC; soạn tài liệu giai đoạn 1–3 |
| ChatGPT Plus (Codex) | 20 USD | Reviewer chéo hãng và agent của máy gatekeeper; phương án thứ hai ở giai đoạn 2 |
| Google AI Pro (Antigravity, Gemini, NotebookLM, Colab) | 19,99 USD | Antigravity: frontend, UI, kiểm thử bằng browser agent. NotebookLM: kho hỏi đáp trên `Project_Docs/` và tài liệu đối thủ ở giai đoạn 1–4. Gemini: ảnh và video cho sản phẩm. Colab: thử nghiệm AI/ML nếu có |

Đủ cả ba gói là khoảng 60 USD mỗi người mỗi tháng, tức khoảng 420 USD cho 7 người. Không phải ai cũng cần cả ba: mỗi member một gói chính theo phần việc được giao, cộng gói của gatekeeper, là khoảng 160 USD/tháng.

Hai lưu ý cho túi tiền sinh viên:

- Claude Pro đủ cho vài giờ mỗi ngày với model mặc định; dùng Opus nhiều trên repo lớn thì thường chạm trần ([Superblocks](https://www.superblocks.com/blog/claude-code-pricing)). Khi chạm trần, chuyển task sang Codex hoặc Antigravity thay vì nâng gói.
- Google tặng 12 tháng AI Pro cho sinh viên đại học Mỹ đủ điều kiện, hạn nhận đến 31/12/2026 ([TechRepublic](https://www.techrepublic.com/fr/article/news-google-ai-pro-free-college-students/)); nên kiểm tra Việt Nam có chương trình tương tự không. GitHub đã tạm dừng đăng ký mới gói Copilot cho sinh viên từ 20/4/2026 ([GitHub Docs](https://docs.github.com/en/copilot/how-tos/copilot-on-github/set-up-copilot/enable-copilot/set-up-for-students)).

## Chọn cụ thể cho Claude Code, Codex và Antigravity

Mỗi năng lực dưới đây có tên repo, skill, MCP hoặc plugin cụ thể, đều miễn phí và chạy trên ba gói agent của team. Skill và MCP dùng chung được giữa ba agent. Bộ nhớ thì mỗi hãng một kiểu, không chuyển qua lại được ([Tome](https://martinp7r.github.io/tome/tool-landscape.html)), nên thứ gì cần nhớ lâu phải nằm trong repo.

### Cài đặt dùng chung trong repo

```text
AGENTS.md                          # nguồn quy tắc duy nhất cho cả ba agent
CLAUDE.md                          # chỉ một dòng: @AGENTS.md
GEMINI.md                          # chỉ trỏ về AGENTS.md, cho Antigravity
.agents/skills/<skill>/SKILL.md    # Codex và Antigravity đọc thẳng
.claude/skills -> ../.agents/skills  # symlink cho Claude Code
.mcp.json                          # MCP cho Claude Code
.agents/mcp_config.json            # MCP cho Antigravity
.claude/settings.json              # quyền và hook của Claude Code
~/.codex/config.toml               # MCP, sandbox, mức duyệt của Codex (mỗi máy)
.beads/                            # danh sách task dùng chung (nếu dùng Beads)
scripts/gatekeeper/
evals/golden-tasks.md
```

Cần `CLAUDE.md` vì Claude Code chưa đọc AGENTS.md trực tiếp, còn Codex đọc skill ở `.agents/skills/` ([Security Boulevard](https://securityboulevard.com/2026/06/15-skill-md-playbooks-that-work-across-cursor-codex-and-antigravity/)). Antigravity cũng lấy skill từ `.agents/skills/` và MCP từ `.agents/mcp_config.json` ([Firecrawl](https://www.firecrawl.dev/blog/antigravity-skills)).

### Bảng chọn theo năng lực

| Năng lực | Chọn cụ thể | Agent | Giai đoạn | Cách dùng |
| --- | --- | --- | --- | --- |
| Skill | `obra/superpowers` (brainstorm → plan → TDD → debug); `multica-ai/andrej-karpathy-skills` (chặn tự suy diễn, sửa lan ngoài phạm vi); `anthropics/skills` (skill-creator, webapp-testing, frontend-design); skill chính chủ của stack: `cloudflare/skills`, `vercel-labs/agent-skills` nếu dùng React; UI/UX Pro Max hoặc Taste Skill cho giao diện; caveman để tiết kiệm token | Cả ba | 1–8 | Cài bằng `npx skills add <org/repo>` vào `.agents/skills/`. Dùng skill-creator để viết skill nội bộ: viết PRD, viết FR, ghi ADR, hỏi trước, mở PR, gatekeeper. Giữ 5–8 skill, vì mỗi skill thêm mô tả vào ngữ cảnh |
| Repo bên ngoài | `bmad-code-org/BMAD-METHOD` (vai BA, PM, Architect, UX, QA); `Fission-AI/OpenSpec` (đề xuất thay đổi sau điểm hàn cứng); `steveyegge/beads` (task và phụ thuộc lưu trong git); `OthmanAdi/planning-with-files` (mẫu file kế hoạch) | Cả ba | 1–3, 5, 7 | BMAD cho phần phân tích nghiệp vụ và sản phẩm. OpenSpec chỉ dùng phần quản lý thay đổi, vì cấu trúc tài liệu đã có. Beads hữu ích nhất ở chế độ một người nhiều agent |
| Tool Calling / MCP | `github/github-mcp-server`, `microsoft/playwright-mcp`, `ChromeDevTools/chrome-devtools-mcp`, `upstash/context7`, `oraios/serena`, Neon MCP, Cloudflare MCP, `getsentry/sentry-mcp` | Claude Code, Codex; Antigravity bỏ Playwright vì đã có browser agent | 4–10 | Bật tối đa 5–6 MCP một lúc. Neon MCP chỉ có quyền trên project dev |
| Plugin | Marketplace `claude-plugins-official`: superpowers, feature-dev, pr-review-toolkit, code-review, security-guidance, commit-commands, hookify, LSP của ngôn ngữ (ví dụ typescript-lsp). Codex và Antigravity: plugin gói skill + MCP để đồng bộ cấu hình cả team | Chủ yếu Claude Code | 7–8 | feature-dev cho tính năng lớn; pr-review-toolkit chạy trước khi mở PR; hookify biến quy tắc cấm thành hook |
| Harness / Runtime / Sandbox | Claude Code: permission mode, danh sách lệnh cấm, sandbox. Codex: sandbox giới hạn trong workspace, duyệt khi cần. Antigravity: permissions, sandbox, JavaScript trên browser đặt "Request review" ([Google Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=en)). Thêm git worktree mỗi task, Testcontainers trên gatekeeper | Cả ba | 5, 7, 8 | Không agent nào chạy chế độ bỏ qua mọi xác nhận trên máy có secret. DevContainer chỉ cần khi team dùng nhiều hệ điều hành |
| Context Engineering & Memory | AGENTS.md là nguồn duy nhất; `Current_Task_Docs/<task>/plan.md` và `handoff.md`; Beads cho task kéo dài nhiều phiên; Context7 cho tài liệu thư viện; NotebookLM cho người hỏi đáp trên `Project_Docs/` | Cả ba | 1–10 | Bộ nhớ riêng của từng agent chỉ dùng cho thói quen cá nhân; quy ước dự án và bài học ghi vào repo |
| Multi-Agent & Orchestration | Cấp team: Issues + `Ownership.md` + gatekeeper. Trên một máy: `BloopAI/vibe-kanban` hoặc `smtg-ai/claude-squad` chạy Claude Code và Codex song song trên các worktree; Antigravity dùng Agent Manager riêng | Cả ba | 1–4, 7 | Giai đoạn 1–4: một hãng viết, hãng khác phản biện theo vai BMAD. Giai đoạn 7: tối đa 2–3 agent song song mỗi người |
| Sub-agent / Handoff | Claude Code: sub-agent trong `.claude/agents/` (explorer dùng model nhỏ, test-writer, reviewer). Codex: custom subagent, GA từ 16/3/2026 ([Daniel Vaughan](https://codex.danielvaughan.com/2026/03/27/codex-cli-in-2026-whats-new/)). Antigravity: browser subagent để kiểm UI | Cả ba | 2, 4, 7, 8 | Bàn giao giữa hai hãng bằng `handoff.md`, ví dụ lập kế hoạch ở Claude Code, giao Codex làm, Antigravity kiểm UI |
| RAG & Codebase Indexing | Serena + ast-grep cho code; `yamadashy/repomix` để nạp cả module vào NotebookLM hoặc Gemini khi phân tích; NotebookLM làm RAG cho tài liệu | Cả ba; NotebookLM cho người | 2–4, 7 | Chưa cần vector DB. Thêm `zilliztech/claude-context` khi codebase đủ lớn để agent bắt đầu tìm sai chỗ |
| Model Routing | Giai đoạn 2: hỏi cả ba hãng cùng một câu, được ba phương án để so tradeoff. Code chính: Claude Code. UI: Antigravity. Review và gatekeeper: Codex. Sub-agent dò code: model nhỏ. Ảnh, video: Gemini | Cả ba | 1–10 | Không cần gateway. Một gói chạm trần thì chuyển task sang hãng khác |
| Human-in-the-Loop | PR review của leader cho `Project_Docs/`; xác nhận của agent chỉ cho lệnh rủi ro; nhãn `need-PO`; quy tắc hỏi trước | Cả ba | 1–10 | Phiên làm việc đồng bộ nên leader duyệt ngay trong phiên |
| Guardrails & RBAC | Quyền GitHub ba tầng; hookify và hook của Codex, Antigravity chặn sửa `Project_Docs/` và chặn push vào `main`; security-guidance; Gitleaks qua pre-commit; Semgrep CE; OSV-Scanner | Cả ba | 5, 7, 8 | Hook là chốt chặn trên máy, gatekeeper là chốt chặn cuối |
| Observability & Tracing | Sentry Developer + Sentry MCP để agent đọc lỗi production; log Cloudflare; GitHub Projects theo dõi AC; nhật ký merge; ccusage để xem token Claude Code | — | 6–10 | Chỉ số tuần: số PR bị trả về, số lần trả về mỗi PR, số AC xanh |
| Evals | `evals/golden-tasks.md`: 5–10 task mẫu từ SRS, chạy trên cả ba agent; Stryker hoặc mutmut để chấm test do agent viết; `promptfoo/promptfoo` nếu sản phẩm có tính năng AI | Cả ba | 5, rồi mỗi lần đổi model hoặc skill | Kết quả golden tasks quyết định bảng phân vai, không phải cảm tính |

## Những điểm đã chỉnh so với bản gốc

Trình tự, tên tài liệu và cách chia thư mục giữ nguyên theo bản của bạn. Chín chỗ dưới đây là bổ sung hoặc điều chỉnh; có thể bỏ bất kỳ chỗ nào.

1. **Gatekeeper làm luôn việc của branch protection và merge queue.** GitHub Free không có hai tính năng này cho repo private, nên quyền merge được giới hạn bằng quyền truy cập.
2. **Gatekeeper không sửa logic.** Bản gốc giao cho gatekeeper "giải quyết xung đột". Bản này chỉ cho nó giải xung đột văn bản tầm thường; xung đột logic được trả về người viết. Lý do: agent gatekeeper không hiểu ý định của hai bên bằng chính người viết.
3. **Tiêu chí chấp nhận chỉ viết một nơi.** Nếu viết cả trong file module lẫn `AC.md`, hai bản sẽ lệch nhau. Vì vậy `AC.md` được chuyển thành bảng truy vết từ AC tới test.
4. **Mock data có schema và trở thành hợp đồng.** Thêm thư mục `contracts/` ở giai đoạn 5 để áp dụng contract-first mà không thêm giai đoạn mới.
5. **Thêm `Process.md` và `Ownership.md` vào output giai đoạn 5.** Bản gốc để trống Input/Process của giai đoạn này. Hai file này là thứ cho phép 7 người làm song song mà không chạm nhau.
6. **`Member_Docs/` chia theo từng member, `Current_Task_Docs/` không commit.** Cách này loại hẳn xung đột tài liệu giữa các máy.
7. **Mỗi giai đoạn có cổng thoát kiểm tra được.** Mũi tên "quay lại nếu cần sửa" được giữ, nhưng sau điểm hàn cứng thì phải qua PO/PM duyệt.
8. **Deploy lên Cloudflare thay vì Vercel.** Gói miễn phí của Vercel cấm dùng thương mại.
9. **Tuỳ chọn: quét nhanh 3–5 đối thủ ngay từ giai đoạn 1.** Deep research ở giai đoạn 4 có thể làm thay đổi FR đã viết trong SRS. Một lượt quét nhẹ từ đầu giúp giảm việc phải viết lại; giai đoạn 4 vẫn giữ nguyên.

## Nguồn

- [Available rules for rulesets — GitHub Docs](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- [Merging a pull request with a merge queue — GitHub Docs](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/merging-a-pull-request-with-a-merge-queue)
- [Pricing changes for GitHub Actions — GitHub](https://resources.github.com/actions/2026-pricing-changes-for-github-actions/)
- [How GitHub Actions pricing works — DEV (11/2026)](https://dev.to/kalemi/how-github-actions-pricing-works-m0o)
- [Fair Use Guidelines — Vercel](https://vercel.com/docs/limits/fair-use-guidelines)
- [Cloudflare Workers vs Vercel — Morph](https://www.morphllm.com/comparisons/cloudflare-workers-vs-vercel)
- [Free plan limits and quotas — Neon (11/2026)](https://neon.com/faqs/free-plan-limits-and-quotas)
- [AI coding plans compared — Automation Atlas (16/11/2026)](https://automationatlas.io/guides/ai-coding-plans-compared/)
- Tài liệu liên quan: [Khung sườn Agentic SDLC — Quy trình & Mảnh ghép (12/2026)](https://claude.ai/artifact/QhZGsGgPpxendR5b6irLD1)

* [Claude Code GitHub Actions — Claude Code Docs](https://code.claude.com/docs/en/github-actions)
* [Donating Agent Skills to the Agentic AI Foundation — Anthropic](https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation)
* [Sentry pricing — Sentry](https://sentry.io/pricing/)
* [Sentry Alternatives in 2026 — Rollbar](https://rollbar.com/blog/sentry-alternatives/)

- [The complete guide to Google Antigravity — Flavio Copes](https://flaviocopes.com/antigravity/)
- [Antigravity skills, rules, workflows and MCP — Firecrawl](https://www.firecrawl.dev/blog/antigravity-skills)
- [Getting Started with Google Antigravity — Google Codelabs](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=en)
- [15 SKILL.md Playbooks across Cursor, Codex and Antigravity — Security Boulevard](https://securityboulevard.com/2026/06/15-skill-md-playbooks-that-work-across-cursor-codex-and-antigravity/)
- [AI Coding Tool Landscape — Tome](https://martinp7r.github.io/tome/tool-landscape.html)
- [Codex CLI in 2026 — Daniel Vaughan](https://codex.danielvaughan.com/2026/03/27/codex-cli-in-2026-whats-new/)
- [Claude Code Pricing 2026 — Superblocks](https://www.superblocks.com/blog/claude-code-pricing)
- [Google AI Pro free for college students — TechRepublic](https://www.techrepublic.com/fr/article/news-google-ai-pro-free-college-students/)
- [Access GitHub Copilot for free as a student — GitHub Docs](https://docs.github.com/en/copilot/how-tos/copilot-on-github/set-up-copilot/enable-copilot/set-up-for-students)
