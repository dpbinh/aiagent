# HomeX Backend: Architecture & Data Layer

## 1. Layered Architecture

```
Controller (endpoint/rest/)
  ↓ validate input, call UseCase, return HXResponseEntity.build(...)
UseCase (usecase/inf/ + usecase/impl/)
  ↓ orchestrate application workflows across services; NO @Transactional
Service (service/inf/ + service/impl/)
  ↓ domain logic, owns @Transactional boundaries, calls Repo/Client
Repository / DAO (dao/ or Spring Data JpaRepository)
  ↓ DB queries only, return entity or projection
Database (Oracle)
```

### Interface + Impl Pattern

Both `UseCase` and `Service` require an interface and an implementation class:

```java
// UseCase
public interface UploadDocumentUseCase {
    DocumentResponse execute(UploadDocumentRequest request);
}

@Service
@RequiredArgsConstructor
public class UploadDocumentUseCaseImpl implements UploadDocumentUseCase {
    private final DocumentService documentService;
    private final UserService userService;

    @Override
    public DocumentResponse execute(UploadDocumentRequest request) {
        userService.validateExists(request.getUserId());
        return documentService.upload(request);
    }
}
```

```java
// Service
public interface UserService {
    UserResponse create(CreateUserRequest request);
}

@Service
@RequiredArgsConstructor
public class UserServiceImpl implements UserService {
    private final UserRepository userRepository;
    private final UserMapper userMapper;

    @Transactional
    @Override
    public UserResponse create(CreateUserRequest request) {
        UserStatus status = UserStatus.fromId(request.getStatusId());
        if (status == null) {
            throw new HXInvalidDataException(UserErrorMessage.INVALID_STATUS);
        }
        User user = userMapper.toEntity(request);
        userRepository.save(user);
        return userMapper.toResponse(user);
    }
}
```

## 2. Database & Liquibase (Oracle)

- **Engine**: Oracle (OJDBC driver), HikariCP connection pool.
- **SQL compatibility**: Always write Oracle-compatible SQL in native queries and Liquibase changesets. No H2 or MySQL syntax assumptions.
- **Liquibase naming**: New changelog files in `src/main/resources/db/changelog/` must be named:
  ```
  db.changelog-release-<release-version>.sql
  ```
  Example: `db.changelog-release-11.4.0.sql`.

## 3. JPA Entities (`homex-*` Services)

### Base Classes (`homex_service_fwk`)

| Base Class | Provides |
|---|---|
| `BaseEntity` | `id` (`Long`, primary key) |
| `TrackingTimeEntity` | `id` + `createdAt` / `updatedAt` audit timestamps |

### No ORM Relationships

Never use `@ManyToOne`, `@OneToMany`, or `@ManyToMany` — even if pre-existing legacy files contain them. Store foreign keys as plain `Long` fields:

```java
@Entity
public class Order extends TrackingTimeEntity {
    private Long userId;     // plain FK
    private Long statusId;   // resolved via dictionary enum
}
```

### Repositories

- Extend `JpaRepository<T, Long>`.
- Execute queries only — no business logic.
- Prefer explicit JPQL or native queries over long derived method names for complex queries.
- Use pagination for large datasets.

### MyBatis (`lds-*` Services Only)

- Follow `XxxDao` interface + `XxxDaoImpl` pattern (`cn.homecredit.lead.gw.mapper`).
- Do **not** migrate JPA patterns into `lds-*` services.

## 4. Dictionary / Enum Pattern

Static lookup data (statuses, types, roles) are enums — never queried from DB. Validate IDs **before** any DB interaction:

```java
public enum UserStatus {
    ACTIVE(1, "ACTIVE"),
    INACTIVE(2, "INACTIVE");

    private final int id;
    private final String code;

    public static UserStatus fromId(int id) { ... }
}
```

Framework helper available in `homex_service_fwk`:
```java
HXEnumHelper.forEnum(UserStatus.class).build(statusId, UserStatus::getId);
```

## 5. MapStruct Mapping

Use MapStruct exclusively (`@Mapper(componentModel = "spring")`). Never map DTO/Entity fields manually:

```java
@Mapper(componentModel = "spring")
public interface UserMapper {
    User toEntity(CreateUserRequest request);
    UserResponse toResponse(User entity);
}
```

## 6. Performance, Caching, Uploads & Messaging Rules

- **No hidden queries**: Avoid `FetchType.LAZY`, implicit joins, and N+1 queries.
- **Transactions**: Keep `@Transactional` short and strictly at the Service layer.
- **Redis**: Use `HXRedisCache`, `HXCacheOperator`, or `@Cacheable` for expensive/frequent reads only. Always define a TTL. Never cache mutable entities.
- **Kafka**: Events must be immutable DTOs (Java `record`), never JPA entities.
- **File uploads**: `multipart/form-data`, handled in the Service layer.
