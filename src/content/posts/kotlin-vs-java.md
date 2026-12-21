---
title: "Kotlin 与 Java 有什么不同"
date: 2026-12-20T22:42:00+08:00
description: "从空安全、属性、数据类、默认参数、扩展函数，到 when、协程和互操作，把 Kotlin 与 Java 在语法和运行时的差别逐条对照。"
cover: "https://img.liuranblog.top/file/post_5.png"
categories: ["技术"]
tags: ["Kotlin", "Java", "JVM", "编程语言"]
reprint: false
---

Java 和 Kotlin 都跑在 JVM 上，编译出来都是 class 文件，同一个项目里可以混着写、互相调用。两者的差别集中在语言层面：Kotlin 把 Java 里一遍遍手写的模板收进语法，把一些要到运行时才暴露的问题挪到编译期。

下面按知识点逐条对照，每处尽量给出 Java 与 Kotlin 的等价写法，最后单独说互操作时容易踩的边界。示例使用 Java 21 与 Kotlin 2.x。

## 入口与基础写法

Java 的入口必须放在类里的静态方法中：

```java
public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, world!");
    }
}
```

Kotlin 的入口是顶层函数，不依赖类：

```kotlin
fun main() {
    println("Hello, world!")
}
```

Kotlin 的一个 `.kt` 文件可以放多个顶层类、顶层函数和顶层属性，文件名不要求和类名一致。Java 的 `public class` 必须和文件名同名，一个文件只放一个。

语句末尾的分号在 Kotlin 里可以省略，字符串支持模板：

```kotlin
val name = "流然"
println("你好，$name")
println("长度：${name.length}")
```

Java 15 起有文本块，但字符串里依然不能直接嵌变量，要用 `formatted` 或者 `+` 拼接。

## 空安全

Java 里的引用默认都可以是 `null`，编译器不区分「这个变量可能有值」和「这个变量一定有值」，问题留到运行时：

```java
String name = null;
int length = name.length();   // NullPointerException
```

Java 14 的 helpful NPE 会提示哪一行、哪个变量为空，`Optional` 和 `@Nullable` 也能减少出错，这些都不改变编译器对空值本身的态度。

Kotlin 把可空写进类型：`String` 不接受 `null`，`String?` 才接受。

```kotlin
var name: String = "流然"
// name = null                 // 编译错误：Null can not be assigned to a non-null type String

var nickname: String? = null
println(nickname?.length)      // null
println(nickname?.length ?: 0) // 0
println(nickname!!.length)     // 抛 NullPointerException
```

`?.` 是安全调用，左边为 `null` 时整个表达式返回 `null`；`?:` 提供默认值；`!!` 是手动断言，明确告诉编译器「这里一定有值」，为空就抛异常。

集合里的可空同样标在类型上：

```kotlin
val a: List<String?> = listOf("a", null)
val b: List<String>? = null
```

晚一点再初始化的非空变量用 `lateinit var`，只读的延迟初始化用 `by lazy`：

```kotlin
lateinit var config: Config

val database by lazy {
    Database.connect()
}
```

从 Java 传过来的值要单独说。Java 方法没有可空标注时，Kotlin 看到的是平台类型 `String!`，写法上可以当非空直接用，也可以当可空用，编译器不拦，实际为空就在运行时抛异常：

```java
public class UserRepo {
    public String findName(int id) {
        return id == 1 ? "流然" : null;
    }
}
```

```kotlin
val repo = UserRepo()
val name: String = repo.findName(2)   // 编译通过
println(name.length)                   // 运行时 NPE
```

给 Java 方法加上 `@Nullable` 或 `@NotNull`，Kotlin 就会按真实的可空性检查。JetBrains、JSpecify、Android 提供的注解 Kotlin 都认。

## val、var 与属性

Java 的字段和访问方法分开写：

```java
public class Person {
    private String name;

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }
}
```

Kotlin 用属性把这两步合成一个声明：

```kotlin
class Person(name: String) {
    var name: String = name
        get() = field.uppercase()
        set(value) {
            field = value.trim()
        }
}
```

`val` 只读，`var` 可写。`field` 是背后的存储字段，自定义 getter/setter 里用它读写。Java 侧看到的仍然是 `getName()` 和 `setName()`，Kotlin 侧直接写 `person.name`。

想在 Java 里直接访问字段、不走方法，加 `@JvmField`。

`val` 和 Java 的 `final` 有一点不同：`final` 只禁止重新赋值；`val` 也禁止重新赋值，但背后的对象照样能改。`val list = mutableListOf(1, 2)` 不能指向别的 `MutableList`，`list.add(3)` 是可以的。

## 数据类与 record

Java 16 的 record 用一个声明表示不可变数据载体：

```java
public record User(String name, int age) {}
```

编译器生成构造器、`name()`、`age()` 访问器，以及 `equals`、`hashCode`、`toString`。

Kotlin 对应的是 data class：

```kotlin
data class User(val name: String, val age: Int)

val a = User("流然", 18)
val b = a.copy(age = 19)
val (name, age) = a
```

data class 同样从主构造器生成 `equals`、`hashCode`、`toString`，另外多两样：`copy` 用来生成修改了部分字段的新对象，`componentN` 支持解构。

两者的区别集中在可变性和扩展上。Java record 的分量是 final，类本身也是 final；Kotlin 的 data class 属性可以声明成 `var`，类可以带方法体，可以实现接口。两边都只把主构造器里的属性算进 `equals`，写在类体里的属性不参与。

`copy` 是浅拷贝，字段指向的对象和原对象是同一个。类里有可变集合时，改副本里的集合会同时改到原对象。

## 默认参数与命名参数

Java 没有默认参数，可选参数一多就靠重载或者 Builder：

```java
void connect(String host) { connect(host, 8080, true); }
void connect(String host, int port) { connect(host, port, true); }
void connect(String host, int port, boolean tls) { ... }
```

Kotlin 直接写在参数列表里：

```kotlin
fun connect(host: String, port: Int = 8080, tls: Boolean = true) {
    ...
}

connect("example.com")
connect("example.com", tls = false)
```

调用时可以按名字传参，也可以跳过中间带默认值的参数。`connect("example.com", tls = false)` 只写了两个参数，语义比三个布尔开关的重载清楚。

默认参数只对 Kotlin 调用方生效。Java 调 `connect` 只能传全三个参数，想让 Java 也享受重载，在函数上加 `@JvmOverloads`。

## 扩展函数与顶层函数

给现有类加方法，Java 的做法是静态工具类：

```java
public final class StringUtils {
    public static boolean isBlank(String s) {
        return s == null || s.trim().isEmpty();
    }
}

StringUtils.isBlank(input);
```

Kotlin 的扩展函数写起来像成员方法：

```kotlin
fun String.isBlank(): Boolean = trim().isEmpty()

"   ".isBlank()   // true
```

编译后仍然是静态方法，接收者变成第一个参数，文件名叫 `StrUtils.kt` 时对应 `StrUtilsKt.isBlank(String)`。想让类名干净一点，在文件开头写 `@file:JvmName("StringUtils")`。

扩展函数按静态类型解析，不参与动态分派。同一个名字按调用处的静态类型决定调用哪个，传入父类引用时不看实际类型。类里本来就有同名成员时，成员优先。

扩展属性同理，可以给已有类加属性语法；扩展属性不能存状态，没有背后的字段。

## 类默认 final，可见性默认 public

Java 的类和方法默认可以被继承和重写，不想被继承才加 `final`。Kotlin 反过来，类和成员默认 `final`，要继承或重写得写 `open`：

```kotlin
open class Animal {
    open fun speak() = "..."

    fun breathe() = "呼吸"
}

class Dog : Animal() {
    override fun speak() = "汪"
}
```

重写必须写 `override`，漏写编译不过。

可见性方面，Java 不写修饰符是包内可见。Kotlin 不写是 `public`，包内可见要写 `internal`，作用范围是整个模块（一个 Gradle module）。`internal` 在字节码里仍然以 public 出现，只是名字带了模块修饰，用来阻止跨模块调用。

## 类型系统里的几个细节

`Any` 对应 Java 的 `Object`，是所有非空类型的根；`Any?` 才是包含 `null` 的根。`Any` 只保证有 `equals`、`hashCode`、`toString` 三个方法，要调用别的需要先判断或转换。

`Unit` 对应 Java 的 `void`，但它是真正的类型，有一个单例值。返回 `Unit` 的函数可以放进 `Result<Unit>` 这类泛型里；Java 的 `void` 无法当类型参数。

`Nothing` 是 Java 没有的底类型。返回 `Nothing` 的函数不会正常返回，只会抛异常或者死循环。标准库的 `TODO()` 返回 `Nothing`，`throw` 表达式的类型也是 `Nothing`，写在 `when` 分支里不会影响其他分支的类型推断。

基本类型在写法上被统一成 `Int`、`Long`、`Double`，编译器尽可能映射为字节码里的 `int`、`long`、`double`。放进泛型或者变成可空类型会装箱成 `Integer`，高频路径上可以用 `IntArray` 这类专用数组避开。`Array<Int>` 是装箱的数组，`IntArray` 才是原生 int 数组。

相等性两边刚好相反，容易记混：

```kotlin
val a = "abc"
val b = String(charArrayOf('a', 'b', 'c'))

println(a == b)   // true，Kotlin 的 == 调 equals
println(a === b)  // false，=== 才是比较引用
```

Java 的 `==` 比较引用，`equals` 比较内容。Kotlin 把 `==` 改成比较内容，引用比较用 `===`。

数组在 Kotlin 里类型不变，`Array<String>` 不能赋给 `Array<Any>`。Java 的数组是协变的，同样赋值能通过编译，往里面塞别的类型时在运行时抛 `ArrayStoreException`。

## when 与 sealed

Java 14 的 switch 表达式和 Java 21 的模式匹配：

```java
String describe(Object value) {
    return switch (value) {
        case Integer i when i > 0 -> "正整数";
        case Integer i -> "非正整数";
        case String s -> "字符串：" + s;
        default -> "其他";
    };
}
```

Kotlin 用 `when`，本身就是表达式，可以直接作为返回值：

```kotlin
fun describe(value: Any): String = when (value) {
    is Int -> if (value > 0) "正整数" else "非正整数"
    is String -> "字符串：$value"
    else -> "其他"
}
```

分支还支持范围判断：

```kotlin
when (score) {
    in 90..100 -> println("优秀")
    in 60..89 -> println("及格")
    else -> println("不及格")
}
```

配合 sealed 类型，`when` 在作为表达式时可以省掉 `else`，编译器检查是否覆盖所有子类：

```kotlin
sealed interface Result
data class Success(val data: String) : Result
data class Failure(val message: String) : Result

fun render(result: Result): String = when (result) {
    is Success -> result.data
    is Failure -> result.message
}
```

Java 17 的 sealed 类要求子类写在 `permits` 列表里，并且位于同一个模块或者同一个包；Kotlin 的 sealed 子类要在同一个包和模块里（Kotlin 1.5 之后由同一文件放宽到同一模块同一包）。

## 集合、lambda 与作用域函数

Java 处理集合通常通过 Stream：

```java
List<String> names = users.stream()
        .filter(u -> u.age() >= 18)
        .map(User::name)
        .toList();
```

Kotlin 直接在集合上调用：

```kotlin
val names = users
    .filter { it.age >= 18 }
    .map { it.name }
```

写法短，行为上有差别：Kotlin 的 `filter`、`map` 直接返回 `List`，每一步都创建中间集合；需要惰性求值时用 `asSequence()`，这时和 Stream 一样按元素逐个处理。

Kotlin 的函数类型写成 `(Int, Int) -> Int`，lambda 写在括号里，或者作为最后一个参数放在括号外：

```kotlin
fun calculate(a: Int, b: Int, op: (Int, Int) -> Int): Int = op(a, b)

calculate(2, 3) { x, y -> x + y }
```

单个参数的 lambda 可以用 `it`。Java 的函数式接口在 Kotlin 里可以直接用 lambda 赋值，Kotlin 自己的接口要声明成 `fun interface` 才能这样写。

常用的作用域函数：

| 函数 | 接收者引用 | 返回值 | 典型用途 |
|---|---|---|---|
| `let` | `it` | lambda 结果 | 判空后处理、链式变换 |
| `also` | `it` | 原对象 | 打印日志、附带操作 |
| `run` | `this` | lambda 结果 | 需要返回结果的配置 |
| `apply` | `this` | 原对象 | 构造后批量设置属性 |
| `with` | `this` | lambda 结果 | 对同一对象连续操作 |

```kotlin
val builder = StringBuilder().apply {
    append("hello")
    append(" ")
    append("kotlin")
}
```

## object、companion object 与 static

Java 的静态成员属于类，单例靠私有构造器加 `getInstance()`：

```java
public class Logger {
    private static final Logger INSTANCE = new Logger();
    public static Logger getInstance() { return INSTANCE; }
    public static final int LEVEL = 1;
}
```

Kotlin 没有 `static` 关键字，对应的写法有三样：

- 顶层函数和顶层属性：直接写在文件里，编译成文件类上的静态成员；
- `object`：声明一个单例，构造器私有，第一次访问时由 JVM 类初始化保证线程安全；
- `companion object`：类内部的伴生对象，用 `类名.成员` 调用。

```kotlin
object Logger {
    fun log(message: String) = println(message)
}

class Database {
    companion object {
        const val PORT = 5432

        fun create(): Database = Database()
    }
}

Logger.log("start")
val db = Database.create()
println(Database.PORT)
```

`object` 单例和 `companion object` 成员在字节码里都是普通对象上的成员，Java 调用要写 `Logger.INSTANCE.log(...)` 或者 `Database.Companion.create()`。加 `@JvmStatic` 后 Java 可以按静态方法调用；`const val` 在双方看来都是编译期常量，Java 直接写 `Database.PORT`。

## 受检异常

Java 把异常分成受检与非受检，`IOException` 这类受检异常要么 `try/catch`，要么在方法上 `throws`，编译器强制检查。

Kotlin 没有受检异常，所有异常都不要求在方法签名里声明：

```kotlin
fun read(path: String): String = File(path).readText()
```

调用方不强制 `try/catch`，错误处理更常用 `Result` 或者自定义返回值。Java 调用方需要知道某个 Kotlin 方法会抛什么受检异常时，在方法上加 `@Throws(IOException::class)`，编译后等同于 Java 的 `throws IOException`。

## 协程与虚拟线程

Java 的并发从 `Thread`、`ExecutorService` 到 `CompletableFuture`，Java 21 增加虚拟线程：由 JVM 调度，阻塞在 I/O 上时让出底层线程，写起来仍然是同步的阻塞代码。

```java
try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
    Future<String> future = executor.submit(() -> fetch());
    System.out.println(future.get());
}
```

Kotlin 提供的是协程，放在单独的 `kotlinx-coroutines-core` 库里。挂起函数用 `suspend` 标记，只能在协程里调用：

```kotlin
suspend fun load(): String {
    delay(100)
    return fetch()
}

fun main() = runBlocking {
    val deferred = async { load() }
    println(deferred.await())
}
```

`delay` 挂起时不占用线程。协程由库实现，编译时把挂起函数改写成状态机，通过 Continuation 恢复执行；虚拟线程由 JVM 实现，对代码没有额外要求。两者解决的方向重叠，一个项目里可以同时使用，Kotlin 代码同样能跑在虚拟线程上。

协程的取消是协作式的，长循环里要检查取消状态或者调用挂起函数，否则 `cancel()` 不会立刻生效。

## 互相调用时的边界

同一个 Gradle 模块里可以同时放 `.java` 和 `.kt` 文件，Kotlin 编译在前，Java 编译在后，双向引用都能解析。边界上有几处约定：

- Kotlin 顶层函数和属性编译到 `文件名Kt` 类，Java 按这个类名调用，或者用 `@file:JvmName` 改名；
- Kotlin 默认参数对 Java 不可见，要加 `@JvmOverloads` 生成重载；
- 伴生对象成员对 Java 是 `Companion` 上的方法，加 `@JvmStatic` 才是静态方法；
- `@JvmField` 把属性暴露成字段，Java 不再走 getter/setter；
- Java 的可空性按注解判断，没注解的是平台类型，Kotlin 编译器不检查；
- `internal` 成员对 Java 是 public，只是名字带模块修饰。

反过来，Kotlin 调 Java 时，SAM 接口可以直接写 lambda，`try-with-resources` 对应 `use` 函数，Java 的静态方法按原样调用。

## 编译、构建与平台

两者都编译成 JVM 字节码，可以在同一个构建里指定相同的 `jvmTarget`。Kotlin 程序运行时依赖 `kotlin-stdlib`，它本身很小，打包时和你的代码一起进 jar。Java 只需要 JDK 标准库。

Gradle 里用 Kotlin 插件：

```kotlin
plugins {
    kotlin("jvm") version "2.2.0"
}
```

注解处理在 Java 里走 `javac` 的 APT，在 Kotlin 里先后有 KAPT 和 KSP。KAPT 通过生成 Java 桩代码复用 Java 注解处理器，速度慢；KSP 直接提供 Kotlin 的符号接口，Room、Moshi 等库都已经迁移。

Kotlin 不止 JVM 一个目标：同一套语言可以编译到 JavaScript、Wasm，也可以编译到原生平台（Kotlin/Native），Android 上 Kotlin 是官方首选语言。Java 的可选目标是 JVM 和 GraalVM 原生镜像，语言本身只面向 JVM。

## 对照表

| 维度 | Java | Kotlin |
|---|---|---|
| 空值 | 引用默认可为 null，运行时检查 | 类型区分可空与非空，编译期检查 |
| 类默认 | 可继承，方法默认可重写 | final，需要 open |
| 默认可见性 | package-private | public，另有 internal |
| 数据载体 | record（16+） | data class，带 copy 和解构 |
| 可选参数 | 重载或 Builder | 默认参数加命名参数 |
| 扩展能力 | 静态工具类 | 扩展函数、扩展属性 |
| 属性 | 字段加 getter/setter | 属性语法，自带 get/set |
| 受检异常 | 编译器强制处理 | 不区分，可用 @Throws 声明 |
| 相等 | == 比引用，equals 比内容 | == 比内容，=== 比引用 |
| 模式匹配 | switch 模式匹配（21） | when 表达式加 sealed |
| 静态成员 | static | 顶层函数、object、companion object |
| 并发 | 线程、虚拟线程、CompletableFuture | 协程（库）、Flow |
| 运行环境 | JVM、GraalVM 原生镜像 | JVM、JS、Wasm、Native |

## 常见错误

**到处写 !!**

`!!` 让编译器放弃检查，为空时抛 NPE。能用 `?.` 和 `?:` 处理的地方先用它们，确实违反约定才断言。

**把 Java 返回值当非空**

平台类型不做检查，从 Java 拿到的值可能是 null。给 Java 接口补上 `@Nullable` / `@NotNull`，或者在调用处按可空处理。

**在 Kotlin 里用 == 比较引用**

`==` 调用 `equals`，比较两个对象是否为同一个实例要用 `===`。

**以为 copy 是深拷贝**

data class 的 `copy` 只复制主构造器里的引用，集合和嵌套对象仍然共享。

**扩展函数当成员函数用**

扩展函数静态解析，不参与多态。把父类对象传到期望子类扩展函数的位置，编译不过；成员函数和扩展函数同名时，成员优先。

**继承类时没写 open**

Kotlin 类默认 final，报错 `Cannot inherit from final class`，父类要加 `open`。

**Java 调不到默认参数和伴生方法**

默认参数要 `@JvmOverloads`，伴生对象要 `@JvmStatic`，否则只能传全参数或者用 `Companion`。

**异常类型在 Java 侧对不上**

Kotlin 方法没有 `throws`，Java 那边 `catch` 受检异常会报 unreachable。需要受检异常时加 `@Throws`。

**泛型里塞基本类型**

`List<Int>` 会装箱成 `List<Integer>`，数值密集的代码用 `IntArray` 或者 `LongArray`。

## 检查清单

- [ ] 可空类型用 `?` 标出，`!!` 只在确定非空的位置出现；
- [ ] Java 方法有可空性注解，平台类型没有直接当非空使用；
- [ ] 只读字段用 `val`，可变字段用 `var`，需要自定义访问逻辑时写 getter/setter；
- [ ] data class 的字段都是数据的一部分，`copy` 之后没有共享可变状态的问题；
- [ ] 默认参数暴露给 Java 的方法加了 `@JvmOverloads`；
- [ ] 扩展函数在静态类型明确的位置调用，没有依赖多态；
- [ ] 需要继承的类写了 `open`，重写写了 `override`；
- [ ] 只给本模块使用的接口用 `internal` 隐藏；
- [ ] 判断是否覆盖所有分支时用 sealed 类型配 `when` 表达式；
- [ ] 引用比较用 `===`，内容比较用 `==`；
- [ ] 可能抛受检异常的 Kotlin 方法对 Java 侧加了 `@Throws`；
- [ ] 协程里的长耗时循环检查取消，不依赖阻塞调用被强行打断；
- [ ] 自定义的 Kotlin 接口需要 lambda 写法时声明成 `fun interface`；
- [ ] 数值密集的集合用 `IntArray` 等专用数组，减少装箱。

## 相关链接

- [Comparison to Java](https://kotlinlang.org/docs/comparison-to-java.html)