# Domain: POS & Salesroom (`homex-pos-mngt`)

- **Service**: `homex-pos-mngt` (Java 21, Spring Boot 3.x) | **Package**: `vn.homecredit.homex.pos`
- **Kong prefix**: `/pos-mngt/` → `/pos-mngt-service/`
- **Scope**: POS master data, visiting plans, shift planning, campaigns, POS documents, surveys, dealer/partner config.

## Key Controllers & Endpoints

- **POS (`PosController`, `CampaignController`, `PosDocumentController`)**: `GET/POST /api/pos`, `GET/PUT* /api/pos/{id}`, `GET /api/pos/campaign`, `GET/POST /api/pos/document`
- **Visiting Plan (`VisitingPlanControllerV2`)**: `GET/POST /v2/api/visiting-plan`, `GET/PUT* /v2/api/visiting-plan/{id}`, `GET /v2/api/visiting-plan/{id}/check-in`
- **Shift Planning (`ShiftPlanningControllerV2`)**: `GET/POST /v2/api/shift-planning`, `GET/PUT* /v2/api/shift-planning/{id}`
- **Surveys**: `GET /api/pos/survey`, `POST /api/pos/survey/response`

## Key Entities (`domain/`)

`PosInfoEntity`, `DealerEntity`, `Partner`, `ShiftPlanning`, `AssignedPosEventLog`, `SurveyQuestion`.

## Android (`homex-android`)

- Salesroom: `vn.hcvn.lm.homex.salesroom`
- Shift planning: `vn.hcvn.lm.module.newHome`
- Visiting plan: `vn.hcvn.lm.module`

*\*Existing `PUT` endpoints are legacy — use `POST` for any new update/state-change endpoints.*
