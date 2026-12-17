# AI Agent Workspace – Product & Technical Specification

**Phiên bản:** 0.1  
**Ngày:** 16/12/2026  
**Trạng thái:** Draft – MVP  
**Ngôn ngữ:** Tiếng Việt

---

## 1. Tổng quan

### 1.1 Mục tiêu

Xây dựng một **AI Agent Workspace** có giao diện Kanban, trong đó mỗi task khi được đưa vào trạng thái thực thi sẽ được gắn với một phiên làm việc (Agent Session) chạy trên coding agent CLI tương thích ACP.

Người dùng có thể:

- Quản lý công việc trên Kanban.
- Kéo task vào `In Progress` để khởi tạo Agent Session.
- Theo dõi trạng thái và hoạt động của agent theo thời gian thực.
- Trao đổi liên tục với agent trong cùng một session.
- Gửi chỉ dẫn bổ sung, yêu cầu agent thay đổi cách triển khai hoặc xử lý lỗi.
- Xem log, thay đổi file, diff và thông tin Git.
- Tiếp tục một session còn tồn tại sau khi giao diện mất kết nối hoặc được mở lại.
- Đưa task sang Review/Done sau khi agent hoàn thành và người dùng xác nhận.

### 1.2 Định hướng sản phẩm

Đây không chỉ là một Kanban Board. Sản phẩm là **Agent Workspace** – nơi Kanban đóng vai trò Control Plane để quản lý task và vòng đời các coding agent.

Nguyên tắc thiết kế:

1. Task và Session là hai thực thể độc lập.
2. Một task có thể có nhiều session theo thời gian hoặc theo vai trò.
3. Mỗi session làm việc trên workspace riêng biệt.
4. Backend quản lý tiến trình CLI và kết nối ACP; trình duyệt không kết nối trực tiếp tới CLI.
5. Không phụ thuộc cứng vào một coding agent cụ thể.
6. Người dùng luôn kiểm soát các hành động quan trọng như cấp quyền, merge hoặc hoàn tất task.

---

## 2. Phạm vi

### 2.1 MVP – In Scope

- Kanban board với các cột: Backlog, Todo, In Progress, Review, Done.
- Tạo, sửa, xem và kéo thả task.
- Khởi tạo coding agent session khi task được chuyển sang In Progress.
- Tạo workspace riêng cho mỗi session, ưu tiên Git worktree.
- Kết nối một ACP-compatible CLI adapter; Antigravity là adapter đầu tiên.
- Chat hai chiều giữa người dùng và agent.
- Nhận và hiển thị event/update từ agent.
- Hiển thị trạng thái session: Starting, Running, Waiting for Input, Completed, Failed, Stopped, Disconnected.
- Resume/reconnect session theo khả năng của agent adapter.
- Lưu lịch sử message và event ở backend.
- Xem terminal output/log dạng streaming.
- Xem danh sách file thay đổi và Git status cơ bản.
- Cho phép dừng session.
- Xử lý lỗi khởi tạo, CLI process thoát và mất kết nối.

### 2.2 Ngoài phạm vi MVP

- Tự động phân rã task thành subtask.
- Tự động điều phối nhiều agent theo workflow.
- Agent tự động merge vào nhánh chính.
- Quản lý CI/CD đầy đủ.
- Tích hợp Jira/Azure DevOps/GitHub Issues.
- Quản lý billing/token/cost chính xác nếu agent không cung cấp dữ liệu đáng tin cậy.
- Chạy agent trên nhiều máy worker hoặc Kubernetes.
- Cho phép nhiều người cùng điều khiển một session với cơ chế phân quyền phức tạp.

---

## 3. Người dùng và use case chính

### 3.1 Vai trò

- **Developer:** tạo task, giao việc cho agent, trao đổi và xem kết quả.
- **Workspace Admin:** cấu hình repository, agent runtime, giới hạn tài nguyên và quyền truy cập.

### 3.2 Luồng sử dụng chính

1. Developer tạo task trên Kanban.
2. Developer kéo task từ `Todo` sang `In Progress`.
3. Backend kiểm tra repository và cấu hình agent.
4. Backend tạo workspace riêng (Git worktree hoặc thư mục isolated).
5. Backend khởi chạy CLI process và thiết lập ACP connection.
6. Backend tạo/khởi tạo ACP session và gửi prompt chứa task context.
7. Agent thực hiện công việc và gửi event về backend.
8. Backend lưu event, cập nhật trạng thái và đẩy dữ liệu tới UI.
9. Developer gửi thêm message trong cùng session khi cần.
10. Agent hoàn tất; backend cập nhật session là `Completed`.
11. Developer kiểm tra diff/log và chuyển task sang `Review`.
12. Sau khi review, developer chuyển task sang `Done`.

### 3.3 Quy tắc chuyển trạng thái

- `Backlog → Todo`: người dùng thao tác.
- `Todo → In Progress`: khởi tạo session.
- `In Progress → Review`: agent hoàn tất hoặc người dùng chủ động đưa sang review.
- `Review → Done`: người dùng xác nhận.
- `In Progress → Todo`: dừng/hủy task theo xác nhận; session được giữ hoặc dừng theo lựa chọn.
- Không tự động chuyển `Review → Done`.
- Nếu khởi tạo agent thất bại, task không được đánh dấu thành công; hiển thị lỗi và cho phép retry.

---

## 4. Thiết kế giao diện

### 4.1 Nguyên tắc UI

- Giao diện desktop-first, tối ưu cho màn hình developer.
- Kanban là màn hình mặc định.
- Mỗi task card thể hiện rõ trạng thái agent/session.
- Click task mở Task Workspace dạng trang chi tiết hoặc panel lớn.
- Các thao tác quan trọng phải có trạng thái loading, kết quả hoặc thông báo lỗi.
- Không hiển thị trạng thái agent suy đoán; chỉ hiển thị trạng thái suy ra từ event/process thực tế.

### 4.2 Màn hình A – Kanban Board

**Bố cục tổng thể**

- Header: tên workspace/project, repository selector, nút tạo task, trạng thái kết nối.
- Board: 5 cột Backlog, Todo, In Progress, Review, Done.
- Mỗi cột có số lượng task.
- Task card có thể kéo thả giữa các cột.

**Task card hiển thị**

- Task ID và title.
- Priority.
- Labels.
- Repository/branch (nếu có).
- Agent badge và session status khi đã có session.
- Thời gian cập nhật gần nhất.
- Indicator khi agent đang cần người dùng phản hồi.

**Ví dụ nội dung card**

```text
TASK-101
Implement Customer Appointment API
Priority: High
Agent: Antigravity
Session: Running
Last activity: 2 minutes ago
```

**Hành vi kéo thả**

- Kéo `Todo → In Progress`: mở xác nhận khởi chạy agent hoặc khởi chạy ngay theo cấu hình workspace.
- Khi khởi chạy: card hiển thị `Starting`.
- Chỉ chuyển trạng thái sau khi backend chấp nhận yêu cầu; nếu khởi tạo thất bại, thông báo lỗi và cho phép retry.
- Kéo task đang chạy sang cột khác phải có xác nhận và quy tắc xử lý session rõ ràng.
- Không tạo session mới chỉ vì người dùng refresh trang hoặc mở lại task.

### 4.3 Màn hình B – Task Workspace

Mở khi click task card.

**Header**

- Task ID, title, priority, status.
- Repository và branch/worktree.
- Agent provider.
- Session status.
- Nút: Stop Session, Resume/Reconnect, Open Diff, Move to Review.

**Bố cục đề xuất**

```text
┌──────────────────────────────────────────────────────────────┐
│ TASK-101  Implement Customer Appointment API    [In Progress]│
│ Repository: sales-core   Branch: agent/task-101               │
├───────────────────────────────┬──────────────────────────────┤
│                               │ Agent Activity                │
│ Conversation                  │                               │
│                               │ 10:21 Reading project files   │
│ User: Implement API...        │ 10:22 Inspecting controller   │
│                               │ 10:24 Editing Appointment...  │
│ Agent: I will inspect...      │ 10:25 Running tests            │
│                               │                               │
│ User: Add validation...       ├──────────────────────────────┤
│                               │ Changed Files                  │
│ Agent: I will update...       │ M AppointmentController.java  │
│                               │ A AppointmentRequest.java     │
│                               │                               │
├───────────────────────────────┴──────────────────────────────┤
│ Message the agent...                               [Send]    │
├──────────────────────────────────────────────────────────────┤
│ Tabs: Activity | Terminal | Diff | Git | Session Info        │
└──────────────────────────────────────────────────────────────┘
```

**Conversation panel**

- Hiển thị message của user và agent.
- Hỗ trợ gửi message mới trong cùng session.
- Hiển thị trạng thái gửi: Sending, Sent, Failed.
- Hiển thị indicator agent đang xử lý nếu adapter cung cấp trạng thái tương ứng.
- Giữ lịch sử khi đóng/mở lại task.
- Hỗ trợ nội dung text và markdown cơ bản.
- Attachment/file context là tính năng mở rộng, chưa bắt buộc trong MVP.

**Agent Activity panel**

- Timeline các event: session started, message received, tool activity, file update, permission request, completion, error.
- Mỗi event có timestamp.
- Không giả định mọi agent đều phát ra cùng loại event; chuẩn hóa event ở adapter và giữ raw payload để debug.

**Terminal panel**

- Hiển thị stdout/stderr hoặc output đã được adapter cung cấp.
- Có nút clear view, không xóa log đã lưu.
- Có thể pause auto-scroll.
- Không cho phép thực thi lệnh tùy ý từ UI trong MVP.

**Diff panel**

- Danh sách file thay đổi.
- Trạng thái Added/Modified/Deleted.
- Xem diff theo file.
- Diff lấy từ Git worktree, không phụ thuộc agent có phát event file change hay không.

**Git panel**

- Branch/worktree.
- Git status.
- Commit list cơ bản.
- Nút mở Pull Request có thể để Phase 2.

**Permission / Approval**

- Khi agent yêu cầu quyền, hiển thị nội dung yêu cầu và các lựa chọn mà ACP adapter cung cấp.
- Người dùng quyết định Allow/Deny.
- Không tự động cấp quyền rộng trong MVP.
- Ghi lại quyết định và thời gian.

### 4.4 Màn hình C – Workspace Settings

- Repository URL/path.
- Default base branch.
- Agent provider mặc định.
- CLI executable path và arguments.
- Environment variables/secrets được cấu hình an toàn.
- Workspace root directory.
- Chính sách tạo Git worktree.
- Số session chạy đồng thời tối đa.
- Chính sách timeout và cleanup.
- Cấu hình quyền mặc định.

Secrets không được trả về frontend hoặc ghi log.

---

## 5. Kiến trúc hệ thống

### 5.1 Logical architecture

```text
┌─────────────────────────────────────────────┐
│                 Web Frontend                │
│  Kanban | Task Workspace | Chat | Diff      │
└──────────────────────┬──────────────────────┘
                       │ REST + WebSocket/SSE
┌──────────────────────▼──────────────────────┐
│             Spring Boot Backend             │
│                                             │
│  Task API             Session Manager       │
│  Board Service        Agent Registry        │
│  Event Store          Workspace Manager     │
│  Realtime Gateway     Process Supervisor    │
│                                             │
└──────────────────────┬──────────────────────┘
                       │ ACP Client
                       │ JSON-RPC over stdio
          ┌────────────┴────────────┐
          │                         │
┌─────────▼──────────┐    ┌─────────▼──────────┐
│ Agent CLI Process A│    │ Agent CLI Process B│
│ ACP Adapter        │    │ ACP Adapter        │
└─────────┬──────────┘    └─────────┬──────────┘
          │                         │
┌─────────▼──────────┐    ┌─────────▼──────────┐
│ Git Worktree A     │    │ Git Worktree B     │
└────────────────────┘    └────────────────────┘
```

### 5.2 Thành phần backend

**Task Service**
- CRUD task.
- Quản lý board/column/order.
- Kiểm tra quy tắc chuyển trạng thái.
- Liên kết task với một hoặc nhiều session.

**Session Manager**
- Tạo và quản lý session.
- Điều phối start, stop, resume/reconnect.
- Quản lý trạng thái session.
- Đảm bảo idempotency khi nhận lệnh khởi chạy.

**Agent Adapter**
- Interface chung cho coding agent.
- Triển khai `AntigravityAcpAdapter` đầu tiên.
- Đóng gói chi tiết protocol thành API nội bộ thống nhất.
- Không để business service phụ thuộc trực tiếp vào JSON-RPC method cụ thể.

**Process Supervisor**
- Khởi chạy CLI bằng process API.
- Quản lý stdin/stdout/stderr.
- Theo dõi process exit.
- Giới hạn CPU/memory/time nếu runtime hỗ trợ.
- Dọn process khi session bị stop hoặc hệ thống shutdown có kiểm soát.

**Workspace Manager**
- Tạo thư mục làm việc riêng.
- Tạo Git worktree từ repository đã cấu hình.
- Quản lý branch theo task/session.
- Thu thập Git status và diff.
- Cleanup theo chính sách, không xóa workspace chưa được xác nhận.

**Event Service**
- Nhận event từ adapter.
- Chuẩn hóa event.
- Lưu lịch sử.
- Phát event cho frontend qua WebSocket hoặc SSE.

### 5.3 Công nghệ đề xuất

| Layer | Đề xuất |
|---|---|
| Frontend | React + TypeScript |
| UI | Tailwind CSS + component library |
| Backend | Java 21 + Spring Boot 3.x |
| Realtime | WebSocket hoặc SSE |
| Database | PostgreSQL |
| Agent protocol | ACP qua JSON-RPC |
| Agent runtime | Antigravity CLI |
| Workspace isolation | Git worktree |
| Process execution | Java Process API |
| Deployment MVP | Một máy host chạy backend và agent CLI |

Có thể thay PostgreSQL bằng database sẵn có nếu môi trường triển khai đã có tiêu chuẩn chung. Không cần Kafka/RabbitMQ trong MVP; database + realtime gateway là đủ cho quy mô ban đầu.

---

## 6. ACP Adapter Design

### 6.1 Nguyên tắc

ACP là giao thức giao tiếp giữa backend client và agent process. Backend cần triển khai phần ACP client theo đúng phiên bản protocol và khả năng mà agent CLI công bố.

Không hard-code giả định rằng mọi ACP implementation đều hỗ trợ toàn bộ capability giống nhau.

### 6.2 Interface nội bộ đề xuất

```java
public interface CodingAgentClient {
    AgentCapabilities getCapabilities();

    AgentSessionHandle startSession(
        AgentSessionConfig config,
        AgentEventListener listener
    );

    void sendMessage(
        AgentSessionHandle session,
        String message
    );

    void cancel(
        AgentSessionHandle session
    );

    AgentSessionHandle resumeSession(
        AgentSessionConfig config,
        String externalSessionId,
        AgentEventListener listener
    );

    void respondToPermission(
        AgentSessionHandle session,
        PermissionResponse response
    );

    void close(
        AgentSessionHandle session
    );
}
```

Đây là interface ứng dụng đề xuất, không phải API chính thức của ACP.

### 6.3 Capability discovery

Khi kết nối agent, adapter cần xác định capability thực tế, ví dụ:

- Session creation.
- Prompt/message support.
- Session resume/load.
- Session fork.
- Cancellation.
- Streaming updates.
- Permission requests.
- File/system operations nếu được công bố.

UI và backend chỉ bật chức năng tương ứng với capability đã xác nhận. Nếu agent không hỗ trợ resume, hệ thống không được giả lập rằng session có thể resume sau khi process đã mất.

### 6.4 Session lifecycle

Trạng thái nội bộ đề xuất:

```text
CREATED
   |
   v
STARTING
   |
   v
RUNNING <------> WAITING_FOR_INPUT
   |
   +-----------> COMPLETED
   |
   +-----------> FAILED
   |
   +-----------> STOPPING ---> STOPPED
   |
   +-----------> DISCONNECTED
```

`DISCONNECTED` không đồng nghĩa với `STOPPED`. Backend cần xác định process còn sống hay không và agent có hỗ trợ reconnect/resume trước khi quyết định trạng thái cuối.

### 6.5 Event normalization

Chuẩn hóa event về một envelope nội bộ:

```json
{
  "eventId": "uuid",
  "taskId": "TASK-101",
  "sessionId": "session-id",
  "eventType": "AGENT_MESSAGE",
  "occurredAt": "2026-12-16T10:30:00+07:00",
  "sequence": 42,
  "payload": {
    "text": "I will add request validation."
  }
}
```

Event type nội bộ đề xuất:

- `SESSION_STARTED`
- `SESSION_STATUS_CHANGED`
- `USER_MESSAGE`
- `AGENT_MESSAGE`
- `AGENT_THOUGHT_OR_PROGRESS` – chỉ dùng nếu adapter có event phù hợp; không mặc định hiển thị nội dung suy luận riêng tư.
- `TOOL_ACTIVITY`
- `PERMISSION_REQUESTED`
- `PERMISSION_RESOLVED`
- `FILE_CHANGED`
- `COMMAND_OUTPUT`
- `SESSION_COMPLETED`
- `SESSION_FAILED`
- `SESSION_DISCONNECTED`

Lưu ý: tên event trên là chuẩn nội bộ của ứng dụng, không phải tên method/event chính thức của ACP.

---

## 7. Data Model

### 7.1 Task

| Field | Type | Ghi chú |
|---|---|---|
| id | UUID | Primary key |
| task_key | String | Ví dụ TASK-101 |
| title | String | Required |
| description | Text | Requirement |
| status | Enum | BACKLOG/TODO/IN_PROGRESS/REVIEW/DONE |
| priority | Enum | LOW/MEDIUM/HIGH/URGENT |
| repository_id | UUID | Repository liên quan |
| created_by | UUID/String | User |
| created_at | Timestamp | |
| updated_at | Timestamp | |

### 7.2 Agent Session

| Field | Type | Ghi chú |
|---|---|---|
| id | UUID | Internal ID |
| task_id | UUID | FK Task |
| provider | String | ANTIGRAVITY |
| external_session_id | String | ACP session ID |
| status | Enum | Session lifecycle |
| workspace_path | String | Host path |
| branch_name | String | Git branch |
| process_id | Long | Có thể null |
| started_at | Timestamp | |
| ended_at | Timestamp | Nullable |
| last_activity_at | Timestamp | |
| error_code | String | Nullable |
| error_message | Text | Nullable |

### 7.3 Agent Message

| Field | Type | Ghi chú |
|---|---|---|
| id | UUID | |
| session_id | UUID | FK |
| role | Enum | USER/AGENT/SYSTEM |
| content | Text/JSON | |
| created_at | Timestamp | |
| delivery_status | Enum | PENDING/SENT/FAILED |

### 7.4 Agent Event

| Field | Type | Ghi chú |
|---|---|---|
| id | UUID | |
| session_id | UUID | FK |
| event_type | String | Internal normalized type |
| sequence | Long | Ordering |
| payload | JSONB | Raw/normalized payload |
| occurred_at | Timestamp | |
| received_at | Timestamp | |

### 7.5 Repository

| Field | Type | Ghi chú |
|---|---|---|
| id | UUID | |
| name | String | |
| clone_url | String | |
| local_path | String | Host path |
| default_branch | String | |
| credential_ref | String | Secret reference, không lưu secret trực tiếp |

---

## 8. API đề xuất

API dưới đây là API nội bộ của ứng dụng, không phải ACP endpoint.

| Method | Endpoint | Mục đích |
|---|---|---|
| GET | `/api/boards/{boardId}` | Lấy board và task |
| POST | `/api/tasks` | Tạo task |
| PATCH | `/api/tasks/{taskId}` | Sửa task |
| POST | `/api/tasks/{taskId}/transition` | Chuyển cột |
| GET | `/api/tasks/{taskId}/sessions` | Danh sách session |
| POST | `/api/tasks/{taskId}/sessions` | Tạo session |
| GET | `/api/sessions/{sessionId}` | Session detail |
| POST | `/api/sessions/{sessionId}/messages` | Gửi message |
| POST | `/api/sessions/{sessionId}/cancel` | Dừng session |
| POST | `/api/sessions/{sessionId}/resume` | Resume/reconnect nếu hỗ trợ |
| GET | `/api/sessions/{sessionId}/events` | Lịch sử event |
| GET | `/api/sessions/{sessionId}/diff` | Lấy Git diff |
| GET | `/api/sessions/{sessionId}/files` | Danh sách file thay đổi |

Realtime channel đề xuất:

```text
/ws/workspaces/{workspaceId}
/ws/sessions/{sessionId}
```

Các message realtime cần có `eventId` và `sequence` để frontend xử lý reconnect, duplicate và ordering.

---

## 9. Các yêu cầu phi chức năng

### 9.1 Reliability

- Lưu task/session/event vào database.
- Không phụ thuộc trạng thái UI để duy trì session.
- Có heartbeat hoặc process health monitoring.
- Xử lý trường hợp backend restart trong khi CLI process còn chạy.
- Có cơ chế reconcile session khi backend khởi động lại.
- Retry có kiểm soát; tránh tạo hai session cho cùng một thao tác kéo thả.
- Ghi log correlation ID gồm task ID và session ID.

### 9.2 Security

- Chạy agent bằng user hệ điều hành ít quyền nhất có thể.
- Workspace isolation theo session.
- Không expose shell/process control trực tiếp ra browser.
- Không gửi secrets trong prompt hoặc log.
- Credential Git lưu trong secret store hoặc cơ chế bảo vệ tương đương.
- Permission request phải được người dùng phê duyệt.
- Giới hạn repository và filesystem path được phép truy cập.
- Cân nhắc container sandbox trước khi cho chạy với repository hoặc prompt không đáng tin cậy.

### 9.3 Resource Management

- Cấu hình giới hạn số session đồng thời.
- Có queue khi vượt giới hạn.
- Timeout cho bước khởi tạo và session không hoạt động.
- Có chính sách stop process và cleanup workspace.
- Theo dõi CPU, memory, disk và số process.
- Không xóa worktree có thay đổi chưa được lưu hoặc chưa được người dùng xác nhận.

### 9.4 Observability

- Log theo `taskId`, `sessionId`, `processId`.
- Metrics: active sessions, startup duration, failed sessions, process exits.
- Hiển thị lỗi thân thiện trên UI và giữ technical detail ở log backend.
- Có trang hoặc khu vực hiển thị session bị lỗi/disconnected.

---

## 10. Xử lý tình huống biên

| Tình huống | Hành vi mong muốn |
|---|---|
| User kéo task hai lần vào In Progress | Idempotency; không tạo hai session ngoài ý muốn |
| CLI khởi động thất bại | Session FAILED; hiển thị lỗi và Retry |
| ACP handshake thất bại | Đóng process; ghi lỗi; cho phép retry |
| Browser refresh | Tải lại task/session từ backend |
| WebSocket mất kết nối | Reconnect; tải event từ sequence cuối cùng |
| Agent process bị kill | Đánh dấu DISCONNECTED/FAILED sau khi reconcile |
| Backend restart | Reconcile process/session; không tự tạo session mới |
| User gửi message khi agent chưa sẵn sàng | Queue hoặc từ chối rõ ràng theo trạng thái |
| Agent yêu cầu permission | Hiển thị approval UI |
| Git worktree tạo thất bại | Không gửi prompt; báo lỗi workspace |
| Hai session dùng cùng task | Phải có session active được chọn rõ ràng; workspace riêng |
| User chuyển task khỏi In Progress | Yêu cầu chọn stop, keep running hoặc cancel theo chính sách |

---

## 11. Kế hoạch triển khai

### Phase 1 – MVP

1. Tạo frontend Kanban.
2. Tạo Task API và database schema.
3. Tạo Workspace Manager với Git worktree.
4. Tạo Process Supervisor.
5. Xây ACP Client adapter cho Antigravity.
6. Tạo session khi task chuyển sang In Progress.
7. Chat hai chiều và streaming event.
8. Hiển thị terminal output, status và changed files.
9. Dừng session và xử lý reconnect cơ bản.
10. Kiểm thử end-to-end.

**Tiêu chí hoàn thành MVP**

- Có thể tạo task và kéo vào In Progress.
- Hệ thống tạo đúng một workspace và session.
- Agent nhận được task description.
- User gửi message bổ sung trong cùng session.
- UI nhận được message/event mới mà không refresh.
- Refresh browser không làm mất lịch sử hoặc tạo session mới.
- Có thể stop session.
- Có thể xem Git diff của workspace.
- Lỗi CLI/ACP được hiển thị và lưu lại.

### Phase 2 – Multi-session

- Chạy nhiều session song song.
- Session queue và concurrency limit.
- Quản lý nhiều repository.
- Session resume/load nếu agent hỗ trợ.
- Git commit/PR workflow.
- Permission management tốt hơn.
- Workspace cleanup policy.
- Container sandbox.

### Phase 3 – Software Factory

- Agent chuyên biệt: Developer, Reviewer, Tester.
- Tự động chuyển task theo workflow.
- Tích hợp CI/CD.
- Tự động tạo PR và cập nhật trạng thái.
- Policy engine và approval gates.
- Dashboard thống kê hiệu suất và chi phí.

---

## 12. Các quyết định kỹ thuật cần xác minh trước khi coding

Các điểm sau cần được spike/prototype, không nên coi là đã được đảm bảo chỉ vì giao thức ACP có hỗ trợ nói chung:

1. Phiên bản Antigravity CLI và lệnh khởi chạy ACP chính xác.
2. Cách truyền cấu hình, working directory và environment variables cho CLI.
3. ACP capability thực tế mà Antigravity công bố.
4. Cách lưu và resume session sau khi process CLI kết thúc hoặc backend restart.
5. Có thể duy trì process/session lâu dài qua nhiều lần reconnect hay không.
6. Cách xử lý approval/permission trong ACP implementation của Antigravity.
7. Có hỗ trợ nhiều process/session đồng thời ổn định trên cùng một host hay không.
8. Điều khoản sử dụng, authentication và giới hạn chạy agent trong môi trường server/headless.
9. Cách lấy file changes/diff đáng tin cậy từ Git worktree.
10. Cách shutdown process tree an toàn trên macOS/Linux.

**Nguyên tắc:** ACP là protocol; khả năng thực tế phụ thuộc vào từng agent implementation. Adapter phải capability-driven và có test tích hợp với đúng phiên bản CLI.

---

## 13. Đề xuất cấu trúc source code

### Backend

```text
src/main/java/.../
  task/
    api/
    application/
    domain/
    infrastructure/
  session/
    api/
    application/
    domain/
    infrastructure/
  agent/
    api/
    application/
    domain/
    acp/
      AcpClient/
      JsonRpcTransport/
      AntigravityAcpAdapter/
    process/
      ProcessSupervisor/
  workspace/
    application/
    domain/
    git/
  event/
    application/
    infrastructure/
    realtime/
  repository/
    api/
    application/
    infrastructure/
  common/
```

### Frontend

```text
src/
  app/
    board/
    tasks/[taskId]/
    settings/
  components/
    kanban/
    task-card/
    agent-chat/
    agent-activity/
    terminal/
    diff-viewer/
    session-status/
  features/
    tasks/
    sessions/
    repositories/
  services/
    api/
    realtime/
  types/
```

---

## 14. Kết luận

MVP nên tập trung giải quyết một vòng lặp hoàn chỉnh:

**Kanban Task → Create Workspace → Start ACP Session → Agent Execution → Human Steering → Review Diff → Complete Task.**

Chưa cần xây dựng orchestration engine hay multi-agent workflow. Khi vòng lặp trên hoạt động ổn định, hệ thống đã có nền tảng để mở rộng thành AI Software Factory.

Thiết kế cần giữ ba ranh giới rõ ràng:

- **Kanban/Task Management:** quản lý công việc và trạng thái.
- **Session Manager:** quản lý vòng đời agent, process và workspace.
- **ACP Adapter:** giao tiếp với coding agent cụ thể.

Nhờ đó có thể thay đổi hoặc bổ sung coding agent trong tương lai mà không phải viết lại toàn bộ ứng dụng.
