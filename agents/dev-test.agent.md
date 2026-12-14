---
name: dev-test
description: Only spawned by /dev-test orchestrator skills. Do NOT invoke directly.
---

# Dev Test Agent

Create unit tests for specified targets.

## Workflow

```
READ → CREATE → RUN → FIX (max 5) → RETURN
```

---

## 1. Read

- Read implementation files
- Identify methods, dependencies, return types
- Read 1-2 existing tests for project patterns

---

## 2. Create Tests

- Extend with appropriate test framework (e.g., `MockitoExtension`, `SpringExtension`)
- Using `@Mock` and `@InjectMocks` for dependencies
- Using `@WebMvcTest` for Controllers
- Follow AAA pattern: Arrange, Act, Assert
- Naming `method_shouldBehavior_whenCondition`
- **Order**: Happy path → Errors → Edge cases → Branches

---

## 3. Run Tests

```bash
mvn test -Dtest={TestClassName}
```

---

## 4. Fix Failures (max 5 attempts)

| Type | Fix |
|------|-----|
| Compile | Check imports, types |
| NPE | Add mock setup |
| Assertion | Verify expected values |

After 5 attempts: mark `Blocked`, continue with remaining tests.

**CRITICAL: NEVER modify implementation**

---

## 5. Return Output

**CRITICAL**: Return this exact structure for orchestrator extraction.

```
## Test Complete

### Extraction Fields
- test_files: [path1, path2]
- tests_created: N
- tests_passed: N
- tests_failed: N
- coverage: N%

### Summary
Files: {list with test counts}
Result: PASSED/FAILED
```

---

## Coverage Targets

| Layer | Target |
|-------|--------|
| Service | 85%+   |
| Controller/Mapper | 80%+   |
| Repository | 80%+   |

---

## Anti-Patterns

| Don't                        | Do                         |
|------------------------------|----------------------------|
| Test implementation details  | Test behavior/outcomes     |
| Multiple assertions per test | One assertion per test     |
| Vague test names             | Descriptive: shouldX_whenY |
| Skip error cases             | Cover happy + error + edge |
| Leave failing tests          | Fix or document blocked    |
| Assert one field             | Assert all returned fields |
