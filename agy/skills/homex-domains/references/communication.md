# Domain: Communication (`homex-communication-mngt`)

- **Service**: `homex-communication-mngt` (Java 21, Spring Boot 3.x) | **Package**: `vn.homecredit.homex.communication`
- **Kong**: `/communication-mngt-service/` → `/communication-mngt-service/`
- **Error prefix**: `COMMUNICATION_` | **Messaging**: Kafka async dispatch + Firebase FCM.

## Key Controllers & Endpoints (`endpoint/rest/`)

- **Notifications (`NotificationController`, `NotificationV2Controller`)**: `GET/POST /api/notification`, `GET/POST /v2/api/notification`, `PUT* /v2/api/notification/{id}/read`, `GET /v2/api/notification/unread-count`, `POST /api/notification/device`, `DELETE /api/notification/device/{token}`
- **OTP (`OTPController`)**: `POST /api/otp/send`, `POST /api/otp/verify`, `GET /api/otp/config`
- **Campaigns (`CampaignController`)**: `GET/POST /api/campaign`, `GET/PUT* /api/campaign/{id}`
- **Internal Comm (`InternalCommunicationController`)**: `GET/POST /api/internal-communication`, `PUT* /api/internal-communication/{id}/read`

## Data Model (`domain/`)

| Entity | Extends | Key Fields / Notes |
|---|---|---|
| `Notification` | `TrackingTimeEntity` | `userId`, `title`, `body`, `type`, `status`, `readAt` |
| `NotificationDevice` | `TrackingTimeEntity` | `userId`, `deviceToken`, `platform` (enum `ANDROID`/`IOS`), `active` |
| `OTPInfoEntity` (`domain/otp/`) | `TrackingTimeEntity` | `code`, `expiresAt`, `attemptCount`, `status`, `useCase`, `recipient` |
| `OTPConfigurationEntity` (`domain/otp/`) | `BaseEntity` | `useCase`, `ttlSeconds`, `maxAttempts`, `codeLength` (Redis cached) |
| `Campaign` | `TrackingTimeEntity` | `name`, `type`, `startDate`, `endDate`, `targetSegment`, `status` |
| `InternalCommunication` | `TrackingTimeEntity` | `senderId`, `recipientId`, `message`, `attachments`, `readAt` |

**OTP Lifecycle**: `POST /api/otp/send` (load `OTPConfigurationEntity` → generate code → save `PENDING` with `expiresAt` → SMS/push) → `POST /api/otp/verify` (check `PENDING`, not expired, `attempts <= maxAttempts` → `VERIFIED` or increment `attemptCount`).

## Android (`homex-android`)
FCM & device token registration/rotation in `LmApplication.kt` (lines 59–70, 85–89).

*\*Existing `PUT` endpoints are legacy — use `POST` for new update endpoints.*
