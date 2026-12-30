---
name: java-test-conventions
description: >-
  Conventions for writing, reviewing, refactoring, and fixing Java/Spring Boot
  unit tests. Use this skill whenever the task involves JUnit 5, Mockito,
  AssertJ, test coverage (JaCoCo), or any test class in a Spring Boot project —
  including creating new tests, reviewing existing tests, debugging failing
  tests, mocking dependencies, writing parameterized tests, or increasing
  coverage for services, mappers, utilities, repositories, or controllers.
  Also trigger when the user mentions @Test, @Mock, @ExtendWith,
  assertThrows, or test naming conventions.
---

# Java/Spring Boot Test Conventions

Apply these rules when writing or reviewing unit tests. See [reference.md](reference.md) for templates and examples.

## Hard Rules

These are non-negotiable — violations must be fixed before committing.

| Rule | Why |
|---|---|
| Never use `Thread.sleep` in tests | Causes flaky tests; use `Awaitility` or `CountDownLatch` for async |
| Never mix raw values with Mockito matchers in a single call | Mockito requires all-matchers or all-raw — mixing causes `InvalidUseOfMatchersException` |
| Never apply broad `eq(...)` replacements across files | Use `eq(...)` only in stubbing/verification args, not in `mock()` or constructor calls |
| Every test must have at least one assertion | A test without assertions proves nothing |
| Only modify test classes — never change implementation code | Test-writing tasks must not alter production code |
| Never use wildcard imports (`import static org.junit.jupiter.api.Assertions.*`) | Import each method explicitly (`assertEquals`, `assertTrue`, etc.) for clarity and to avoid conflicts |
| All tests must pass (`mvn test`) before committing | No broken tests in the codebase |

## Conventions

### Test Structure

- **Pattern**: AAA (Arrange, Act, Assert) — mark each section with a comment
- **Class naming**: `{ClassName}Test` in the same package as the class under test
- **Method naming**:
  - **HomeX (`homex-*`)**: `testXxx_whenCondition_shouldOutcome` (e.g. `testCreate_whenStatusIdIsInvalid_shouldThrowException`)
  - **Non-HomeX default**: `{methodName}_with{Condition}_should{ExpectedResult}()`
- **Setup**: `@ExtendWith(MockitoExtension.class)` directly on each test class (no base test class) + `@Mock` / `@InjectMocks`
- **Imports**: Never use wildcard/grouping imports — import each assertion and matcher explicitly
- **Assertions**: Prefer AssertJ fluent assertions; JUnit 5 explicit assertion imports also acceptable

### HomeX-Specific Test Patterns

- **MapStruct mappers**: Load only the mapper implementation class — never the full application context:
  ```java
  @ExtendWith(SpringExtension.class)
  @SpringBootTest(classes = {UserMapperImpl.class})
  class UserMapperTest { ... }
  ```
- **`@Value` field injection**: Spring cannot inject `@Value` into `final` fields; inject test values with `ReflectionTestUtils.setField(service, "maxRetry", 3)`.
- **JDK 21 required**: Default JDK 26 breaks Mockito inline mocks (e.g. `S3Client`). Ensure `JAVA_HOME` points to Temurin/OpenJDK 21 before running `mvn test`.
- **Legacy & E2E scope**: Keep existing test patterns in `lds-*` services. For `homex-test-automation` (Cucumber/Serenity), run by Cucumber tag rather than `mvn clean test`.

### What to Test

1. **Happy path first** — core functionality works as expected
2. **Null inputs** — every public method should have null-handling tests
3. **Empty collections** — empty list, empty map, empty string
4. **Boundary values** — zero, negative, max values where applicable
5. **Error paths** — expected exceptions with `assertThrows` (single method invocation only)

### Test Data

- Use builders when available (`Entity.builder()...build()`)
- Extract repeated setup into private helper methods — avoid copy-paste across tests
- Use `@ParameterizedTest` with `@MethodSource` or `@CsvSource` when tests share logic but differ only in input data

### Coverage

- **Target**: >80% line coverage (JaCoCo)
- **Focus**: All public methods, both positive and negative scenarios
- **Command**: `mvn clean install -Pcoverage -Dmaven.surefire.plugin.timeout=600`

### Quality Checklist

Before committing, verify:
1. Method names follow `method_withCondition_shouldResult` convention
2. Tests follow AAA pattern with section comments
3. Null inputs handled (exception or graceful return)
4. Test data is minimal and representative
5. No unused variables, assignments, or imports
6. No duplicate test logic — consolidate with `@ParameterizedTest` or helpers
7. Coverage >80% achieved
8. Tests run fast (no external dependencies, no `Thread.sleep`)

## Test Commands

```bash
mvn test                                                    # all tests
mvn test -Dtest=CollectionUtilsTest                         # specific class
mvn test -Dtest=*UtilsTest -Dmaven.surefire.plugin.timeout=300  # pattern + timeout
mvn clean install -Pcoverage -Dmaven.surefire.plugin.timeout=600 # with coverage
```

## Gotchas

- Do not run broad matcher replacements across test files (e.g., replacing `Tuple.class` with `eq(Tuple.class)` globally) -> Use `eq(...)` only in Mockito stubbing/verification arguments, keep direct class-literal calls as `mock(Tuple.class)`.
- Do not mix raw values with Mockito matchers in a single method call (e.g., `verify(repo).deleteByIdAndCodes(1L, argThat(...))`) -> When one argument uses a matcher, all arguments must use matchers: `verify(repo).deleteByIdAndCodes(eq(1L), argThat(...))`.
- Do not use `any(RawType.class)` causes unchecked assignment warnings when the method expects a generic type (e.g., `Repository<T>`) — `.class` literals don't carry generic info due to type erasure → Use `ArgumentMatchers.any()` instead.
- Do not use `Arrays.asList()` with a single argument → Use `List.of()` instead; use `Arrays.asList()` only when a mutable list with a fixed size is explicitly needed.
- Do not stub only one argument variant of a method that the code under test also calls with other arguments inside a catch-all → stub every variant, since strict stubs throw `PotentialStubbingProblem` (a RuntimeException) that a production `catch` can silently swallow.
