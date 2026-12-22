# Reference: Test Templates and Examples

## Class Structure Template

```java

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@ExtendWith(MockitoExtension.class)
class ClassNameTest {

    @Mock
    private Dependency dependency;

    @InjectMocks
    private Service service;

    @Test
    void methodName_withCondition_shouldExpectedResult() {
        // Arrange
        InputType input = createTestData();

        // Act
        ReturnType result = service.methodName(input);

        // Assert
        assertEquals(expected, result);
    }
}
```

## Naming Examples

```java
// Utility method — null input
@Test
void isEmpty_withNullCollection_shouldReturnTrue() {
    assertTrue(CollectionUtils.isEmpty(null));
}

// Utility method — valid input
@Test
void transform_withValidData_shouldApplyTransformation() {
    // Arrange
    Collection<LongKey> data = Arrays.asList(new LongKey(1L), new LongKey(2L));

    // Act
    Collection<String> result = CollectionUtils.transform(data, key -> key.getValue().toString());

    // Assert
    assertEquals(2, result.size());
    assertTrue(result.containsAll(Arrays.asList("1", "2")));
}
```

## Test Data Creation

### Simple Objects

```java
LongKey key = new LongKey(1L);
LocalDateTime now = LocalDateTime.now();
List<String> items = Arrays.asList("item1", "item2", "item3");
Collection<String> emptyCollection = Collections.emptyList();
```

### Complex Objects (Builders)

```java
PromotionCampaign model = PromotionCampaign.builder()
    .key(new LongKey(1L))
    .code("CAMP001")
    .name("Test Campaign")
    .status(CampaignStatus.ACTIVE)
    .build();

CampaignEntity entity = CampaignEntity.builder()
    .id(1L)
    .code("CAMP001")
    .name("Test Campaign")
    .status(CampaignStatus.ACTIVE)
    .build();
```

## Pattern: Mapper Testing

```java
@Test
void modelToEntity_shouldMapAllFieldsCorrectly() {
    // Arrange
    YourModel model = YourModel.builder()
        .key(new LongKey(1L))
        .code("TEST001")
        .name("Test Name")
        .build();

    // Act
    YourEntity result = mapper.modelToEntity(model);

    // Assert
    assertNotNull(result);
    assertEquals(model.getKey().getValue(), result.getId());
    assertEquals(model.getCode(), result.getCode());
    assertEquals(model.getName(), result.getName());
}
```

## Pattern: Service with Mocks

```java
@ExtendWith(MockitoExtension.class)
class ServiceTest {

    @Mock
    private Repository repository;

    @InjectMocks
    private Service service;

    @Test
    void method_withMockDependency_shouldReturnExpectedResult() {
        // Arrange
        when(repository.findById(anyLong())).thenReturn(Optional.of(mockEntity));

        // Act
        Result result = service.method(1L);

        // Assert
        assertNotNull(result);
        verify(repository).findById(1L);
    }
}
```

## Pattern: Null Handling

```java
// When null should throw
@Test
void methodName_withNullInput_shouldThrowException() {
    assertThrows(NullPointerException.class, () -> service.methodName(null));
}

// When null is handled gracefully
@Test
void methodName_withNullInput_shouldReturnNull() {
    assertNull(service.methodName(null));
}
```

## Pattern: Parameterized Tests

```java
@ParameterizedTest
@MethodSource("isEmptyTestCases")
void isEmpty_shouldReturnExpectedResult(Collection<?> input, boolean expected) {
    assertEquals(expected, CollectionUtils.isEmpty(input));
}

static Stream<Arguments> isEmptyTestCases() {
    return Stream.of(
        Arguments.of(null, true),
        Arguments.of(Collections.emptyList(), true),
        Arguments.of(Arrays.asList("item"), false)
    );
}
```
