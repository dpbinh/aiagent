# Test Phase Worker Instructions

Executed by a fresh `invoke_subagent` (`TypeName: "self"`, `Model: "Gemini Helium (Medium)"`) spawned by `dev-test` for a single test phase.

## Workflow

```
READ → CREATE → RUN → FIX (max 5) → RETURN
```

1. **Read**: Read `test_plan_phase_XX.md`, target implementation files, 1–2 existing tests for project style, and `skills/java-test-conventions/SKILL.md`.
2. **Create Tests**:
   - Use `@ExtendWith(MockitoExtension.class)` (no base test class), `@Mock`, `@InjectMocks`.
   - MapStruct mappers: `@ExtendWith(SpringExtension.class)` + `@SpringBootTest(classes = {XxxMapperImpl.class})`.
   - `@Value` fields: inject via `ReflectionTestUtils.setField(...)`.
   - Naming: `testXxx_whenCondition_shouldOutcome` in HomeX (`homex-*`), or `{methodName}_with{Condition}_should{ExpectedResult}` elsewhere.
   - Follow AAA pattern (`// Arrange`, `// Act`, `// Assert`), explicit imports (no wildcards), no `Thread.sleep`.
   - Order: Happy path → Null/empty inputs → Boundary values → Error paths.
3. **Run Tests**:
   - Java BE (HomeX): `mvn test -Dtest={TestClassName}` (ensure JDK 21 `JAVA_HOME`; never `mvnd`/`mvnw`).
4. **Fix Failures (max 5 attempts)**:
   - **CRITICAL: NEVER modify production implementation files.** If a test exposes a real production bug, report it clearly under `implementation_bugs` and stop retrying.
   - After 5 attempts on a test issue, mark `Blocked` and continue remaining tests.
5. **Return Exact Extraction Block**:

```markdown
## Test Complete

### Extraction Fields
- test_files: [path1, path2]
- tests_created: N
- tests_passed: N
- tests_failed: N
- coverage: N%
- implementation_bugs: []

### Summary
Files: {list with test counts}
Result: PASSED/FAILED
```
