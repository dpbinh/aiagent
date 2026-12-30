# HomeX Backend: API Surface, Logging, Serialization & Exceptions

## 1. Package Naming (`homex-*`)

```
vn.homecredit.homex.<domain>.endpoint.rest.XxxController
vn.homecredit.homex.<domain>.usecase.inf.XxxUseCase
vn.homecredit.homex.<domain>.usecase.impl.XxxUseCaseImpl
vn.homecredit.homex.<domain>.service.inf.XxxService
vn.homecredit.homex.<domain>.service.impl.XxxServiceImpl
vn.homecredit.homex.<domain>.client.XxxFeignClient
vn.homecredit.homex.<domain>.config.*
```

*(Note: `samobile-service` uses root `vn.homecredit.saonmobile`; `homex-contract-mngt` uses `controller/`; `homex-report` uses `endpoint/controller/`.)*

## 2. REST API & Controller Rules

- **Response envelope**: Always return `HXResponseEntity.build(result)` (wraps `HXResponse<T>` or `HXDefaultResponse` from `homex_service_fwk`). Never return raw `ResponseEntity` or unwrapped objects.
- **No `PUT` for new endpoints**: Use `GET` (reads), `POST` (create/update/state-change, e.g. `POST /api/release-file/{id}/sync-status`), `DELETE` (removal). Matching Feign clients must also use `@PostMapping`. Existing `@PutMapping` endpoints are legacy — do not copy them.
- **No business logic or exception catching** in controllers; let `ApiExceptionHandler` handle exceptions centrally.

### URL Patterns

| Pattern | Example | Usage |
|---|---|---|
| `/api/{resource}` | `/api/pos` | Standard v1 endpoint |
| `/v2/api/{resource}` | `/v2/api/notification` | Explicit v2 |
| `/internal/api/{resource}` | `/internal/api/contract` | Internal service-to-service |
| `/{partner}/v1/api/{resource}` | `/cao-phong/v1/api/order` | Partner ingestion |

### Controller Template

```java
@Slf4j
@RestController
@RequestMapping("/api/user")
@RequiredArgsConstructor
public class UserController {
    private final CreateUserUseCase createUserUseCase;

    @PostMapping
    public HXResponseEntity<UserResponse> create(@RequestBody @Valid CreateUserRequest request) {
        log.info(HXMarker.req(request), "Received createUser request");
        return HXResponseEntity.build(createUserUseCase.execute(request));
    }
}
```

## 3. Logging (`@Slf4j` + `HXMarker`)

> Overrides `homex-architecture.md`: **Never** use `HXLogger` or `HXArg` in `homex-*` services (those are for `lds-*` only).

Use `@Slf4j` (or `LoggerFactory.getLogger(...)`) combined with `HXMarker` (`vn.homecredit.homex.log.HXMarker`) passed as the **first argument** to SLF4J log calls:

| Method | Log JSON Field | Use When |
|---|---|---|
| `HXMarker.req(value)` | `request` | Inbound request body (controller entry, Feign payload) |
| `HXMarker.res(value)` | `response` | Result object returned to caller or from downstream call |
| `HXMarker.arg(value)` | `arg` | Any single parameter (default field name) |
| `HXMarker.of(name, value)` | `<name>` | Any parameter with custom field name |

Combine multiple markers with `.and(...)`:
```java
log.info(HXMarker.res(result).and(HXMarker.of("posCode", posCode)), "Fetched POS commodities");
```

Rules:
- Never concatenate objects into message strings (`log.info("result: " + result)`).
- Keep the message string (second argument) short and static.

## 4. Entity & DTO JSON `toString()`

`HXMarker` writes `value.toString()` verbatim as a raw JSON field. Therefore **every JPA Entity and DTO** must override `toString()` to produce valid JSON via manual string concatenation, including **all** fields:

```java
@Override
public String toString() {
    return "{"
            + "\"id\":" + id
            + ", \"posCode\":\"" + posCode + "\""
            + ", \"address\":\"" + address + "\""
            + "}";
}
```

Rules:
- Numeric / boolean fields: no quotes (`"\"id\":" + id`).
- String / date fields: escaped quotes (`"\"code\":\"" + code + "\""`).
- Nested Entity/DTO or collections: rely on their own JSON `toString()` (do not re-quote).
- Include **all** fields — do not omit fields for brevity.

## 5. Exception Handling (`homex-*` Services)

Do **not** throw `ServiceException` (from `lds-common`) or generic `Exception`.

### 1. Define Service-Specific `ErrorMessage` Enum in `config/`

```java
package vn.homecredit.homex.<service>.config;

import vn.homecredit.homex.exception.ErrorMessage;

public enum <Service>ErrorMessage implements ErrorMessage {
    SOME_INVALID_CASE("001");

    private final String code;

    <Service>ErrorMessage(String code) {
        this.code = code;
    }

    @Override
    public String code() {
        return this.code;
    }

    @Override
    public String serviceName() {
        return "<SERVICE>"; // e.g. "REPORT", "LDS", "SECURITY"
    }
}
```

Runtime output: `errorCode` = `REPORT_001`, `errorKey` = `REPORT_SOME_INVALID_CASE`.

### 2. Throw `HXInvalidDataException` (Unchecked)

```java
throw new HXInvalidDataException(
        ReportErrorMessage.ACTIVITY_EVENT_METADATA_INVALID_KEYS,
        String.format("Invalid metadata keys for type %s", type));
```

### 3. Handle Centrally in `ApiExceptionHandler`

```java
@RestControllerAdvice
public class ApiExceptionHandler extends HXDefaultApiExceptionHandler {
    @ExceptionHandler(HXException.class)
    public ResponseEntity<BaseResponse> handleHXException(HXException e) {
        log.warn("HX exception code {} key {} message {}", e.getErrorCode(), e.getErrorKey(), e.getMessage());
        return buildResponse(e.getErrorKey(), e.getMessage());
    }
}
```

## 6. Feign Clients

- Package: `vn.homecredit.homex.<domain>.client.XxxFeignClient`.
- Annotate main Spring Boot class with `@EnableHXFeignInterceptor` to propagate auth headers and trace IDs.
- Use `@PostMapping` (never `@PutMapping`) for new write/state-change endpoints.
