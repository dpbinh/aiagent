# Domain: Reporting & Analytics (`homex-report`)

- **Service**: `homex-report` (Java 21, Spring Boot 3.x) | **Package**: `vn.homecredit.homex.report`
- **Kong**: `/report/` → `/report-service/`
- **Infra**: Kafka consumer (`UserEventTracking`, `LeadEventLog`), Redis cache (always with TTL), pagination for large datasets.
- **Related Cron Jobs**: `homex-cronjob-sync-mistake-report`, `homex-cronjob-cleanup-lead-event-logs`.

## Key Controllers & Endpoints (`endpoint/controller/`)

- **KPI (`KpiReportController`, `KpiReportControllerV2`)**: `GET /api/report`, `GET /api/report/v2`, `GET /api/report/{id}`, `GET /api/report/menu`
- **Assignment (`AssignmentReportController`)**: `GET /api/assignment`, `GET /api/assignment/{employeeId}`, `GET /api/assignment/summary`
- **Mistake Reports (`MistakeReportControllerV2`)**: `GET /api/mistake-report/v2`, `GET/PUT* /api/mistake-report/v2/{id}`
- **Sales Performance (`SalesPerformanceReportController`)**: `GET /api/sales-performance`, `GET /api/sales-performance/summary`, `GET /api/sales-performance/ranking`
- **Report UI (`ReportUIController`)**: `GET/POST /api/ui`

## Key Entities (`domain/`)

`KpiReport`, `KpiMenu`, `MistakeReportItem`, `LeadEventLog`, `EmployeeAssignmentSummaryEntity`, `UserEventTracking`.

## Android (`homex-android`)
Mistake correction: `vn.hcvn.lm.viewmodel.mistakeCorrection`.

*\*Existing `PUT` endpoints are legacy — use `POST` for new update endpoints.*
