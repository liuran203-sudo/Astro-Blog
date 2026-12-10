---
title: "从零开始写 NeoForge 1.21.1 Mod（一）：了解与环境配置"
date: 2026-12-10T23:00:00+08:00
description: "NeoForge 1.21.1 的开发环境怎么装，MDK 目录、gradle.properties、主类和 runClient 分别做什么，一步步把第一个能加载的 Mod 跑起来。"
cover: "https://img.liuranblog.top/file/post_06.png"
categories: ["Minecraft MOD 开发"]
tags: ["Minecraft", "1.21.1", "NeoForge", "MOD开发", "Java"]
series: ["Minecraft NeoForge 1.21.1 模组开发"]
slug: "78629709"
reprint: false
---

这是 NeoForge 1.21.1 模组开发系列的第一篇。系列会从一个空项目开始，做出一个有方块、物品、配方、数据生成和简单交互的模组。第一篇只搭环境，写一个能启动、能在 Mods 列表里看到的 Mod。方块和物品从下一篇开始。

示例项目使用 Example Mod、examplemod 和 com.example.examplemod。

先把 JDK、IDEA、MDK 和 Gradle 配好，让 `runClient` 成功启动一次。环境跑通，后面的方块、物品、配方才有地方写。

## NeoForge 是什么

NeoForge 是 Minecraft Java 版的模组加载器，代码包名以 `net.neoforged` 开头。它从 Forge 分叉出来，1.20.1 之后的很多模组陆续转到了 NeoForge。1.21.1 对应 NeoForge 21.1.x，使用 Java 21。

一个 Mod 打包出来是一个 jar，里面通常有四类东西：

- Java 代码，负责注册内容、处理事件、写游戏逻辑；
- `META-INF/neoforge.mods.toml`，告诉 NeoForge 这个模组叫什么、modid 是什么、依赖哪些版本；
- `assets`，放纹理、模型、语言文件、声音这些客户端资源；
- `data`，放配方、战利品表、标签、世界生成这些服务端数据。

NeoForge 启动时会读取元数据，找到带 `@Mod` 注解的主类，创建主类实例，然后把注册表、事件总线和资源加载器准备好。你的代码通过注册表把方块、物品、实体加进游戏，通过事件总线响应游戏里的各种时机。

Forge 时代的很多写法在 NeoForge 里已经换掉了。1.16、1.18 教程里的 `mods.toml`、旧版注册 API 和部分 Mixin 配置，照抄到 1.21.1 容易卡在包名、元数据文件名和注册方式上。看教程时先确认它对应的 Minecraft 版本和加载器。

## 几个基础概念

### modid

modid 是模组的唯一标识，相当于这个模组在游戏里的命名空间。示例用：

```text
examplemod
```

modid 只能包含小写字母、数字和下划线，长度 2 到 64 个字符。它必须和主类 `@Mod` 里的值一致，也要和 `assets/examplemod`、`data/examplemod` 的目录名一致。两个模组用了同一个 modid，游戏会直接拒绝加载。

### 主类

主类是 NeoForge 进入你代码的入口，用 `@Mod` 标记：

```java
@Mod(ExampleMod.MODID)
public class ExampleMod {
    public static final String MODID = "examplemod";

    public ExampleMod(IEventBus modEventBus) {
        // 注册事件、DeferredRegister 都从这里开始
    }
}
```

构造器里可以接收 `IEventBus`、`ModContainer` 这类参数，NeoForge 会自动注入。后面添加方块、物品时，`DeferredRegister` 也要在这里挂到 mod 事件总线上。

### 资源与数据

`src/main/resources` 放手写的资源。客户端能看到的东西放 `assets/examplemod`，比如：

```text
assets/examplemod/textures/item/example_item.png
assets/examplemod/models/item/example_item.json
assets/examplemod/lang/zh_cn.json
```

服务端逻辑用的数据放 `data/examplemod`，比如配方、战利品表、标签。`src/generated/resources` 是 Data Generator 的输出目录，里面的 JSON 由 `runData` 生成，不要手改。手改之后下一次生成会被覆盖。

### 客户端与服务端

Minecraft 有物理客户端和专用服务端。单人游戏里，客户端和服务端跑在同一个进程里；开服时，专用服务端没有客户端渲染相关的类。

只引用 `net.minecraft.client` 下类的代码，要放进 `client` 子包，并用 `Dist.CLIENT` 限制加载。把客户端代码混进公共代码，`runClient` 可能正常，`runServer` 会直接崩。开发后期每次发布前跑一次 `runServer`，能省掉很多排查时间。

### 事件总线

NeoForge 有两个常用的总线：

- mod 事件总线：构造器里的 `IEventBus`，处理注册、加载、客户端初始化这些事件；
- NeoForge 事件总线：`NeoForge.EVENT_BUS`，处理服务器启动、玩家登录、方块交互这些游戏事件。

`@SubscribeEvent` 标记的方法注册到哪条总线，取决于它监听的事件类型。实现 `IModBusEvent` 的事件走 mod 总线，其余走 NeoForge 总线。分不清时先看事件所在的包和接口。

## 准备工具

### JDK 21

NeoForge 1.21.1 需要 Java 21，64 位。安装 Microsoft OpenJDK 21、Eclipse Temurin 21 或其他 OpenJDK 21 都可以。装完后在终端确认：

```bash
java -version
```

输出里应该能看到 `21`。如果系统里还装着 Java 8 或 17，`JAVA_HOME` 要指向 JDK 21，IDEA 里的 Gradle JVM 也要选 21。

NeoForge 官方文档会跟着最新版本更新，现在打开可能看到 JDK 25 的要求。那是给最新版 Minecraft 的。1.21.1 项目用 JDK 21，别照着最新页面的版本装。

### IntelliJ IDEA

IDEA Community 或 Ultimate 都可以。导入 Gradle 项目后，在 `Settings > Build, Execution, Deployment > Build Tools > Gradle` 里把 `Gradle JVM` 设成 JDK 21。这个设置影响 Gradle 编译，和项目 SDK 是两回事。

### Git 和磁盘空间

Git 不是必须的，但建议从第一天就用版本控制。首次 Gradle 同步会下载 Minecraft、NeoForge、映射表和一堆依赖，磁盘预留 10 GB 以上比较稳妥。项目路径尽量短，不要带中文和空格，后面排查路径问题时省事。

## 下载 MDK

最直接的方式是 NeoForge 官方的 Mod Generator：

```text
https://neoforged.net/mod-generator/
```

填写：

- Mod Name：`Example Mod`
- Mod Id：`examplemod`
- Package Name：`com.example.examplemod`
- Minecraft Version：`1.21.1`
- Gradle Plugin：`ModDevGradle`

点击下载，得到一个 zip。解压到类似 `D:\Dev\ExampleMod` 的目录，然后用 IDEA 打开这个目录。IDEA 会识别 `build.gradle`，询问是否作为 Gradle 项目导入。

也可以从 NeoForgeMDKs 的 `MDK-1.21-ModDevGradle` 模板起步，再把 `gradle.properties` 里的版本改成 1.21.1。模板自带的 `build.gradle`、Gradle Wrapper 和目录结构都能直接用。

下载完成后先不要急着写代码。等 Gradle 同步结束，确认项目没有红色报错，再开始改配置。

## 认识项目目录

一个典型的 ModDevGradle 项目大致是这样：

```text
ExampleMod/
├─ build.gradle
├─ settings.gradle
├─ gradle.properties
├─ gradlew
├─ gradlew.bat
├─ gradle/
│  └─ wrapper/
└─ src/
   └─ main/
      ├─ java/
      │  └─ com/example/examplemod/
      │     └─ ExampleMod.java
      ├─ resources/
      │  ├─ assets/examplemod/
      │  └─ data/examplemod/
      └─ templates/
         └─ META-INF/
            └─ neoforge.mods.toml
```

几个目录的分工：

- `gradle.properties`：版本号、modid、模组名称、包名，主要改这里；
- `build.gradle`：ModDevGradle 插件、Java 版本、运行配置；
- `settings.gradle`：Gradle 插件仓库；
- `src/main/java`：Java 源码；
- `src/main/resources`：手写资源；
- `src/main/templates`：元数据模板，构建时展开到 `build/generated/sources/modMetadata`；
- `src/generated/resources`：Data Generator 输出，不要手改；
- `run`：第一次 `runClient` 后生成，放游戏存档、日志和配置；
- `build/libs`：`gradlew build` 生成的 jar。

有的模板把 `neoforge.mods.toml` 放在 `src/main/resources/META-INF`，效果一样。判断标准：打包进 jar 的 `META-INF/neoforge.mods.toml` 内容正确就行。

## 改 gradle.properties

`gradle.properties` 决定项目版本和模组信息，先改它。示例配置：

```properties
org.gradle.jvmargs=-Xmx2G
org.gradle.daemon=true
org.gradle.parallel=true
org.gradle.caching=true
org.gradle.configuration-cache=true

parchment_minecraft_version=1.21.1
parchment_mappings_version=2024.11.17

minecraft_version=1.21.1
minecraft_version_range=[1.21.1]
neo_version=21.1.186
loader_version_range=[1,)

mod_id=examplemod
mod_name=Example Mod
mod_license=MIT
mod_version=1.0.0
mod_group_id=com.example.examplemod
mod_authors=YourName
mod_description=Example Mod tutorial project.
```

各字段含义：

- `minecraft_version=1.21.1`：项目目标版本，必须和 `neo_version` 对应。1.21.1 用 21.1.x，1.21 用 21.0.x，两边不能混。
- `minecraft_version_range=[1.21.1]`：模组声明支持的 Minecraft 版本。入门项目先写精确版本，确认稳定后再考虑放宽。
- `neo_version=21.1.186`：示例使用的 NeoForge 版本。可以换成 21.1.197 或更新的 21.1.x，改完让 Gradle 重新同步。
- `loader_version_range=[1,)`：FML 加载器版本范围，1.21.1 项目保持这个写法即可。
- `mod_id=examplemod`：必须和主类 `@Mod` 的值、资源目录名一致。
- `mod_name=Example Mod`：显示在 Mods 列表里的名称，可以有空格和大小写。
- `mod_license=MIT`：模组协议，元数据里必填。示例用 MIT，实际项目按自己的情况选。
- `mod_version=1.0.0`：模组版本，建议用语义化版本。
- `mod_group_id=com.example.examplemod`：Maven group，也要和 Java 包名对应。
- `mod_authors`、`mod_description`：作者和简介，会显示在 Mods 列表里。

改完后，Java 源码目录应该是：

```text
src/main/java/com/example/examplemod/ExampleMod.java
```

包名、目录、`mod_group_id` 三者保持一致，后面加类时不容易迷路。

## build.gradle 里需要确认的地方

MDK 已经把 `build.gradle` 写好了，入门阶段不需要从零写。确认下面几块没有报错即可：

```groovy
plugins {
    id 'java-library'
    id 'net.neoforged.moddev' version '2.0.96'
}

version = mod_version
group = mod_group_id

base {
    archivesName = mod_id
}

java.toolchain.languageVersion = JavaLanguageVersion.of(21)

neoForge {
    version = project.neo_version

    parchment {
        mappingsVersion = project.parchment_mappings_version
        minecraftVersion = project.parchment_minecraft_version
    }

    runs {
        client { client() }
        server {
            server()
            programArgument '--nogui'
        }
        data {
            data()
            programArguments.addAll '--mod', project.mod_id, '--all',
                '--output', file('src/generated/resources/').getAbsolutePath(),
                '--existing', file('src/main/resources/').getAbsolutePath()
        }
    }

    mods {
        "${mod_id}" {
            sourceSet(sourceSets.main)
        }
    }
}
```

需要确认的地方：

- `net.neoforged.moddev` 是 ModDevGradle 插件，负责下载 Minecraft、应用映射、生成运行配置；
- `java.toolchain.languageVersion = JavaLanguageVersion.of(21)` 把编译目标锁在 Java 21；
- `neoForge.version` 读取 `gradle.properties` 里的 `neo_version`；
- `runs` 里的 `client`、`server`、`data` 对应 `runClient`、`runServer`、`runData`；
- `mods` 块把主源码集绑定到 `examplemod`，NeoForge 才知道哪些代码属于这个模组。

模板里的插件版本可能是 2.0.96，也可能更高。保持模板自带的版本，不要为了对齐上面的版本降级。

模板里通常还有一个 `generateModMetadata` 任务，用来把 `src/main/templates` 里的 `${...}` 替换成 `gradle.properties` 的值。不要把这个任务删掉，也不要把生成的 `build/generated/sources/modMetadata` 提交到 Git。

## neoforge.mods.toml 做什么

`neoforge.mods.toml` 是模组元数据。1.21.1 的文件名是 `neoforge.mods.toml`，Forge 时代的 `mods.toml` 已经不再使用。

一个最小版本大致如下：

```toml
modLoader = "javafml"
loaderVersion = "${loader_version_range}"
license = "${mod_license}"

[[mods]]
modId = "${mod_id}"
version = "${mod_version}"
displayName = "${mod_name}"
authors = "${mod_authors}"
description = '''${mod_description}'''

[[dependencies.${mod_id}]]
modId = "neoforge"
type = "required"
versionRange = "[${neo_version},)"
ordering = "NONE"
side = "BOTH"

[[dependencies.${mod_id}]]
modId = "minecraft"
type = "required"
versionRange = "${minecraft_version_range}"
ordering = "NONE"
side = "BOTH"
```

`${...}` 是 Gradle 占位符，构建时由 `generateModMetadata` 读取 `gradle.properties` 替换。改 `gradle.properties` 就够了，不用在这里重复写 modid 和版本号。

`version = "${mod_version}"` 在开发环境里会显示 `1.0.0`。有的模板写 `${file.jarVersion}`，开发环境可能显示 `0.0NONE`，第一次看到不用紧张，打包后会读 jar 的 manifest。

## 写第一个主类

把 `ExampleMod.java` 改成下面这样。这个版本只写日志和一个 common setup 监听器，方块和物品下一篇文章再加。

```java
package com.example.examplemod;

import com.mojang.logging.LogUtils;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.bus.api.SubscribeEvent;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.event.lifecycle.FMLCommonSetupEvent;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.server.ServerStartingEvent;
import org.slf4j.Logger;

@Mod(ExampleMod.MODID)
public class ExampleMod {
    public static final String MODID = "examplemod";
    public static final Logger LOGGER = LogUtils.getLogger();

    public ExampleMod(IEventBus modEventBus) {
        modEventBus.addListener(this::commonSetup);
        NeoForge.EVENT_BUS.register(this);
    }

    private void commonSetup(FMLCommonSetupEvent event) {
        LOGGER.info("Example Mod common setup");
    }

    @SubscribeEvent
    public void onServerStarting(ServerStartingEvent event) {
        LOGGER.info("Example Mod server starting");
    }
}
```

代码里的对应关系：

- `package com.example.examplemod;` 必须和文件所在目录一致；
- `MODID` 的值必须和 `gradle.properties` 的 `mod_id`、`neoforge.mods.toml` 里的 `modId` 一致；
- 构造器参数 `IEventBus` 是 mod 事件总线，`modEventBus.addListener` 用来监听加载阶段事件；
- `NeoForge.EVENT_BUS.register(this)` 把当前实例注册到游戏事件总线，`@SubscribeEvent` 才会生效；
- `FMLCommonSetupEvent` 适合放一些全局初始化，后面注册内容时还会用到。

如果 IDEA 提示 `Cannot resolve symbol 'neoforged'`，先等 Gradle 同步完成。依赖还没下载完时，IDE 的索引会短暂失效。

## 启动游戏

### 第一次同步

用 IDEA 打开项目根目录，信任项目，等待右下角的 Gradle 同步结束。第一次会下载 Minecraft、NeoForge 和 Parchment 映射，速度取决于网络，慢的时候半小时以上都正常。

同步完成后，检查 `External Libraries` 里有没有 `net.neoforged:neoforge` 和 Minecraft 的源码。没有的话，执行一次：

```bash
./gradlew --refresh-dependencies
```

Windows PowerShell 用：

```powershell
.\gradlew.bat --refresh-dependencies
```

### 运行客户端

在项目根目录执行：

```bash
./gradlew runClient
```

Windows：

```powershell
.\gradlew.bat runClient
```

第一次启动会生成 `run` 目录，下载游戏资源，然后打开 Minecraft 主菜单。进入 `Mods` 列表，应该能看到你的 Mod，示例里显示为 `Example Mod`，版本是 `1.0.0`。看到这一项，说明 modid、主类、元数据和资源加载都通了。

控制台里会看到类似这样的日志：

```text
Example Mod common setup
```

进入一个世界后，服务端启动事件会再打一行：

```text
Example Mod server starting
```

### 运行服务端

客户端跑通后，建议再跑一次专用服务端：

```bash
./gradlew runServer
```

第一次启动会因为没有接受 EULA 而退出。打开 `run/eula.txt`，把 `eula=false` 改成 `eula=true`，再启动。服务端默认开启正版验证，开发账号进不去，把 `run/server.properties` 里的 `online-mode` 改成 `false`，重启后就能用 `localhost` 连接。

### 打包

确认没问题后执行：

```bash
./gradlew build
```

生成的 jar 在 `build/libs/examplemod-1.0.0.jar`。这个 jar 可以放进正式游戏的 `mods` 目录，也可以上传到模组平台。开发阶段的 `runClient` 不需要这个 jar，Gradle 会直接从源码加载。

## 常见问题

**`Unsupported class file major version` 或 `invalid source release: 21`**

Gradle 用错 JDK 了。检查 `java -version` 和 IDEA 的 Gradle JVM，两个都指向 JDK 21。改完执行 `./gradlew --stop` 再重新同步，避免旧的 Gradle 守护进程还在用 Java 17。

**Gradle 卡在 `createMinecraftArtifacts` 或下载超时**

先确认网络能访问 NeoForge 的 Maven 仓库。国内网络可以在 `build.gradle` 里换 ForgeCDN 镜像：

```groovy
repositories.clear()

repositories {
    maven { url = uri("https://neoforged.forgecdn.net/releases") }
    maven { url = uri("https://neoforged.forgecdn.net/mojang-meta") }
    maven { url = uri("https://libraries.minecraft.net/") }
    maven { url = uri("https://maven.aliyun.com/repository/public") }
}
```

`repositories.clear()` 会清掉 ModDevGradle 自动添加的官方仓库，再换成镜像。正常网络不需要这段，下载一直超时再试。改完执行 `./gradlew --refresh-dependencies`。仍然失败时，可以删除用户目录下的 `.gradle/caches` 再同步，代价是重新下载依赖。

插件本身解析失败时，`settings.gradle` 也要加同样的镜像：

```groovy
pluginManagement {
    repositories {
        maven { url "https://neoforged.forgecdn.net/releases" }
        gradlePluginPortal()
    }
}
```

**Mods 列表里没有你的 Mod**

按顺序检查：

1. `gradle.properties` 的 `mod_id` 和主类 `@Mod` 的值是否一致；
2. `build/generated/sources/modMetadata/META-INF/neoforge.mods.toml` 是否生成；
3. `build/resources/main/META-INF/neoforge.mods.toml` 是否存在；
4. `run/logs/latest.log` 里有没有 mod 加载失败的堆栈。

如果元数据目录是空的，手动执行 `./gradlew generateModMetadata`，再看输出。

**专用服务端崩溃，客户端正常**

公共代码里引用了客户端类。把相关类移到 `client` 子包，用 `@EventBusSubscriber(modid = ExampleMod.MODID, value = Dist.CLIENT)` 或 `FMLEnvironment.dist == Dist.CLIENT` 限制加载，然后重新跑 `runServer`。

**`runServer` 启动后马上退出**

先看 `run/eula.txt` 是否接受 EULA，再看 `run/server.properties` 的 `online-mode`。这两项是第一次开服最常见的两个坑。

## 下一篇

环境跑通后，下一篇从第一个物品开始：用 `DeferredRegister.Items` 注册物品，写 `Item.Properties`，把它放进创造模式标签，再补上 `assets/examplemod` 下的模型、纹理和语言文件。物品能出现在游戏里之后，方块、配方和数据生成就好接了。

## 参考资料

- [NeoForge 官方文档：Getting Started](https://docs.neoforged.net/docs/gettingstarted/)
