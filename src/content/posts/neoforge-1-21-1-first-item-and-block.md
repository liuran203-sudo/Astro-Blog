---
title: "从零开始写 NeoForge 1.21.1 Mod（二）：第一个物品与方块"
date: 2026-12-13T23:00:00+08:00
description: "用 DeferredRegister 注册第一个物品和方块，补上 BlockItem、创造模式标签、模型、纹理、语言文件、掉落表和挖掘标签，让它们真正出现在游戏里。"
cover: "https://img.liuranblog.top/file/post_8.jpg"
categories: ["Minecraft MOD 开发"]
tags: ["Minecraft", "1.21.1", "NeoForge", "MOD开发", "Java"]
series: ["Minecraft NeoForge 1.21.1 模组开发"]
slug: "29461519"
reprint: false
---

上一篇把 MDK 跑起来了，这一篇开始往注册表里放东西。目标很具体：一个能拿在手里的物品 `example_item`，一个能放在地上的方块 `example_block`，以及它们对应的方块物品、创造模式标签、模型、纹理、语言文件、掉落表和挖掘标签。

示例仍然使用 Example Mod、`examplemod` 和 `com.example.examplemod`。代码放在 `src/main/java/com/example/examplemod`，资源放在 `src/main/resources`。

## 这一篇要完成什么

完成后，游戏里应该能看到这些结果：

- 创造模式里多出一个 `Example Mod` 标签页；
- 标签页里有 `example_item` 和 `example_block`；
- 物品有图标，拿在手里能看到；
- 方块能放置，外观正常；
- 用石镐挖掉方块，它会掉落自己；
- 中英文语言文件都能显示正常名称。

这篇先把注册和资源走通，方块行为、配方和数据生成留到后面。

## DeferredRegister 在做什么

Minecraft 的方块和物品分别放在两张注册表里：

- 方块走 `Registries.BLOCK`；
- 物品走 `Registries.ITEM`。

NeoForge 不允许在静态初始化阶段直接往注册表里塞对象。注册表还没准备好，直接调用 `Registry.register` 会拿到空结果或者直接崩。`DeferredRegister` 的做法是先收集一堆 `Supplier`，等到对应的注册事件发生时再创建对象。

一个 `DeferredRegister` 的基本结构：

```java
public static final DeferredRegister.Items ITEMS =
        DeferredRegister.createItems(ExampleMod.MODID);
```

`createItems` 是 NeoForge 提供的快捷方法，等价于创建一个 `DeferredRegister<Item>`。方块用 `DeferredRegister.createBlocks`。两者最后都要在主类构造器里挂到 mod 事件总线：

```java
ModBlocks.BLOCKS.register(modEventBus);
ModItems.ITEMS.register(modEventBus);
```

这里的 `modEventBus` 是主类构造器里的 `IEventBus`，不是 `NeoForge.EVENT_BUS`。注册表事件走 mod 总线，游戏事件才走 NeoForge 总线。

还有一个常见的坑：`DeferredItem.get()` 和 `DeferredBlock.get()` 要等到注册完成后才能调用。静态字段初始化时不要写 `ModItems.EXAMPLE_ITEM.get()`，否则可能拿到空值。需要提前引用时，传 `Supplier` 或者 `DeferredItem` 本身。

## 注册第一个物品

先建 `ModItems`：

```text
src/main/java/com/example/examplemod/registry/ModItems.java
```

内容如下：

```java
package com.example.examplemod.registry;

import com.example.examplemod.ExampleMod;
import net.minecraft.world.item.BlockItem;
import net.minecraft.world.item.Item;
import net.neoforged.neoforge.registries.DeferredItem;
import net.neoforged.neoforge.registries.DeferredRegister;

public final class ModItems {
    public static final DeferredRegister.Items ITEMS =
            DeferredRegister.createItems(ExampleMod.MODID);

    public static final DeferredItem<Item> EXAMPLE_ITEM = ITEMS.register(
            "example_item",
            () -> new Item(new Item.Properties().stacksTo(16))
    );

    public static final DeferredItem<BlockItem> EXAMPLE_BLOCK_ITEM = ITEMS.register(
            "example_block",
            () -> new BlockItem(ModBlocks.EXAMPLE_BLOCK.get(), new Item.Properties())
    );

    private ModItems() {
    }
}
```

逐段拆开看：

- `DeferredRegister.Items` 是物品注册表的容器；
- `ITEMS.register("example_item", ...)` 注册一个 ID 为 `examplemod:example_item` 的物品；
- `DeferredItem<Item>` 是注册结果的句柄，真正对象要等注册事件之后才存在；
- `new Item.Properties().stacksTo(16)` 把最大堆叠数改成 16，默认是 64；
- `new BlockItem(...)` 把方块变成可放置的物品，下一节再解释。

`Item.Properties` 里常用的设置：

| 方法 | 作用 |
| --- | --- |
| `stacksTo(16)` | 最大堆叠数，默认 64 |
| `durability(250)` | 设置耐久，物品会变成可损耗工具 |
| `food(FoodProperties)` | 设置食物属性 |
| `rarity(Rarity.RARE)` | 设置稀有度颜色 |
| `fireResistant()` | 防火，掉进岩浆不会烧掉 |

第一个物品只改堆叠数，其他属性保持默认。ID 只能用小写字母、数字和下划线，`example_item` 这种写法最稳。

## 注册第一个方块

方块单独建 `ModBlocks`：

```text
src/main/java/com/example/examplemod/registry/ModBlocks.java
```

内容如下：

```java
package com.example.examplemod.registry;

import com.example.examplemod.ExampleMod;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.SoundType;
import net.minecraft.world.level.block.state.BlockBehaviour;
import net.neoforged.neoforge.registries.DeferredBlock;
import net.neoforged.neoforge.registries.DeferredRegister;

public final class ModBlocks {
    public static final DeferredRegister.Blocks BLOCKS =
            DeferredRegister.createBlocks(ExampleMod.MODID);

    public static final DeferredBlock<Block> EXAMPLE_BLOCK = BLOCKS.register(
            "example_block",
            () -> new Block(BlockBehaviour.Properties.of()
                    .strength(3.0F, 3.0F)
                    .requiresCorrectToolForDrops()
                    .sound(SoundType.STONE))
    );

    private ModBlocks() {
    }
}
```

`BlockBehaviour.Properties` 决定方块的基础行为：

- `strength(3.0F, 3.0F)`：第一个值是挖掘耗时，第二个值是爆炸抗性；
- `requiresCorrectToolForDrops()`：必须用正确的工具挖，才会掉落；
- `sound(SoundType.STONE)`：放置、破坏、行走时使用石头音效。

这里的 `new Block(...)` 是普通方块，没有朝向、没有交互、没有实体。第一个方块先用它，把注册、模型、掉落跑通。需要旋转、发光、打开界面时，再写自己的 `Block` 子类。

`DeferredBlock<Block>` 和 `DeferredItem<Item>` 一样，都是延迟注册的句柄。主类里先注册 `BLOCKS`，再注册 `ITEMS`，因为方块物品要拿方块对象。

## 给方块补一个 BlockItem

方块注册进 `Registries.BLOCK` 之后，世界里有这个方块，但玩家背包里还没有对应的物品。要让它能被拿在手里、放进创造栏、右键放置，需要再注册一个 `BlockItem`。

`ModItems` 里已经有这一行：

```java
public static final DeferredItem<BlockItem> EXAMPLE_BLOCK_ITEM = ITEMS.register(
        "example_block",
        () -> new BlockItem(ModBlocks.EXAMPLE_BLOCK.get(), new Item.Properties())
);
```

这里故意让方块和方块物品使用同一个路径 `example_block`。这样资源路径、语言键和 `/give` 命令都好对应：

- 方块 ID：`examplemod:example_block`；
- 方块物品 ID：`examplemod:example_block`；
- 方块模型：`examplemod:block/example_block`；
- 方块物品模型：`examplemod:item/example_block`；
- 语言键：`block.examplemod.example_block`。

如果不需要自定义 `Item.Properties`，可以换成 NeoForge 的快捷方法：

```java
public static final DeferredItem<BlockItem> EXAMPLE_BLOCK_ITEM =
        ITEMS.registerSimpleBlockItem(ModBlocks.EXAMPLE_BLOCK);
```

它会自动用方块的注册名创建 `BlockItem`，默认属性。第一个方块用哪种写法都可以，显式写 `new BlockItem(...)` 更容易看清关系。

## 把注册挂到主类

注册类写好后，主类构造器要按顺序挂上去：

```java
package com.example.examplemod;

import com.example.examplemod.registry.ModBlocks;
import com.example.examplemod.registry.ModCreativeTabs;
import com.example.examplemod.registry.ModItems;
import com.mojang.logging.LogUtils;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.event.lifecycle.FMLCommonSetupEvent;
import org.slf4j.Logger;

@Mod(ExampleMod.MODID)
public class ExampleMod {
    public static final String MODID = "examplemod";
    public static final Logger LOGGER = LogUtils.getLogger();

    public ExampleMod(IEventBus modEventBus) {
        ModBlocks.BLOCKS.register(modEventBus);
        ModItems.ITEMS.register(modEventBus);
        ModCreativeTabs.TABS.register(modEventBus);

        modEventBus.addListener(this::commonSetup);
    }

    private void commonSetup(FMLCommonSetupEvent event) {
        LOGGER.info("Example Mod common setup");
    }
}
```

顺序是方块、物品、创造模式标签。`DeferredRegister` 只是把内容挂到总线上，真正创建对象发生在注册事件里；方块先注册，`BlockItem` 构造时才能拿到方块对象。

如果此时启动游戏，物品和方块已经存在于注册表里，但还不一定能在创造模式里找到。下一步补标签页。

## 创造模式标签

NeoForge 可以给模组建自己的创造模式标签页。新建 `ModCreativeTabs`：

```text
src/main/java/com/example/examplemod/registry/ModCreativeTabs.java
```

内容如下：

```java
package com.example.examplemod.registry;

import com.example.examplemod.ExampleMod;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.chat.Component;
import net.minecraft.world.item.CreativeModeTab;
import net.minecraft.world.item.ItemStack;
import net.neoforged.neoforge.registries.DeferredHolder;
import net.neoforged.neoforge.registries.DeferredRegister;

public final class ModCreativeTabs {
    public static final DeferredRegister<CreativeModeTab> TABS =
            DeferredRegister.create(Registries.CREATIVE_MODE_TAB, ExampleMod.MODID);

    public static final DeferredHolder<CreativeModeTab, CreativeModeTab> EXAMPLE_TAB =
            TABS.register("example_tab", () -> CreativeModeTab.builder()
                    .title(Component.translatable("itemGroup.examplemod.example_tab"))
                    .icon(() -> new ItemStack(ModItems.EXAMPLE_ITEM.get()))
                    .displayItems((parameters, output) -> {
                        output.accept(ModItems.EXAMPLE_ITEM.get());
                        output.accept(ModItems.EXAMPLE_BLOCK_ITEM.get());
                    })
                    .build());

    private ModCreativeTabs() {
    }
}
```

几个关键点：

- `Registries.CREATIVE_MODE_TAB` 是创造模式标签页的注册表；
- `title(...)` 使用翻译键，不要直接写死中文或英文；
- `icon(...)` 接收一个 `Supplier<ItemStack>`，这里用示例物品当图标；
- `displayItems(...)` 决定标签页里显示哪些物品，顺序就是这里的添加顺序；
- `TABS.register(modEventBus)` 已经在主类里挂上。

翻译键约定是 `itemGroup.<modid>.<tab>`。这里的 `example_tab` 对应：

```json
"itemGroup.examplemod.example_tab": "Example Mod"
```

如果不想建自己的标签页，也可以监听 `BuildCreativeModeTabContentsEvent`，把物品塞进原版的 `BUILDING_BLOCKS`、`INGREDIENTS` 等标签页。这个事件走 mod 总线，等配方篇再展开。

## 资源文件

Java 代码只完成注册。游戏能不能画出图标、显示名字、挖掉后掉落，取决于 `src/main/resources` 下的资源。

这一篇需要的目录：

```text
src/main/resources/
├─ assets/examplemod/
│  ├─ blockstates/
│  │  └─ example_block.json
│  ├─ models/
│  │  ├─ block/
│  │  │  └─ example_block.json
│  │  └─ item/
│  │     ├─ example_item.json
│  │     └─ example_block.json
│  ├─ textures/
│  │  ├─ block/
│  │  │  └─ example_block.png
│  │  └─ item/
│  │     └─ example_item.png
│  └─ lang/
│     ├─ en_us.json
│     └─ zh_cn.json
└─ data/
   ├─ examplemod/
   │  └─ loot_table/
   │     └─ blocks/
   │        └─ example_block.json
   └─ minecraft/
      └─ tags/
         └─ block/
            ├─ mineable/
            │  └─ pickaxe.json
            └─ needs_stone_tool.json
```

1.21.1 的数据目录用单数：`loot_table`、`tags/block`。旧教程里的 `loot_tables`、`tags/blocks` 在这个版本不会生效。

### 物品模型和纹理

物品模型放在 `assets/examplemod/models/item/example_item.json`：

```json
{
  "parent": "minecraft:item/generated",
  "textures": {
    "layer0": "examplemod:item/example_item"
  }
}
```

`parent` 用 `minecraft:item/generated`，这是普通平面物品的模型。`layer0` 指向纹理路径，不要带 `.png` 后缀。

对应的纹理放在：

```text
assets/examplemod/textures/item/example_item.png
```

建议用 16×16 的 PNG，背景透明。先用一个简单的像素图标占位，后面再换正式美术。

### 方块模型、blockstate 和方块物品模型

方块需要三份 JSON，分别负责三件事：

1. `models/block/example_block.json`：方块在世界里的几何和纹理；
2. `blockstates/example_block.json`：方块状态到模型的映射；
3. `models/item/example_block.json`：方块物品在背包和手里的模型。

方块模型：

```json
{
  "parent": "minecraft:block/cube_all",
  "textures": {
    "all": "examplemod:block/example_block"
  }
}
```

`cube_all` 表示六个面用同一张纹理。纹理放在：

```text
assets/examplemod/textures/block/example_block.png
```

方块状态：

```json
{
  "variants": {
    "": {
      "model": "examplemod:block/example_block"
    }
  }
}
```

这个方块没有朝向、年龄、开关等属性，所以 `variants` 里只有一个空字符串键。以后加 `facing`、`axis` 之类的属性，键会变成 `facing=north`、`axis=y` 这种形式。

方块物品模型：

```json
{
  "parent": "examplemod:block/example_block"
}
```

`models/item/example_block.json` 直接继承方块模型，背包里就会显示方块的样子。少了这一份，方块物品会变成紫黑方块。

### 语言文件

英文：

```json
{
  "item.examplemod.example_item": "Example Item",
  "block.examplemod.example_block": "Example Block",
  "itemGroup.examplemod.example_tab": "Example Mod"
}
```

中文：

```json
{
  "item.examplemod.example_item": "示例物品",
  "block.examplemod.example_block": "示例方块",
  "itemGroup.examplemod.example_tab": "示例模组"
}
```

语言键的格式：

- 物品：`item.<modid>.<path>`；
- 方块：`block.<modid>.<path>`；
- 创造模式标签：`itemGroup.<modid>.<tab>`。

键名写错时，游戏里会直接显示键本身，比如 `item.examplemod.example_item`。

### 掉落表

方块被挖掉后要掉落自己，需要战利品表：

```text
data/examplemod/loot_table/blocks/example_block.json
```

内容：

```json
{
  "type": "minecraft:block",
  "pools": [
    {
      "bonus_rolls": 0.0,
      "conditions": [
        {
          "condition": "minecraft:survives_explosion"
        }
      ],
      "entries": [
        {
          "type": "minecraft:item",
          "name": "examplemod:example_block"
        }
      ],
      "rolls": 1.0
    }
  ],
  "random_sequence": "examplemod:blocks/example_block"
}
```

`survives_explosion` 的作用是方块被爆炸破坏时不额外掉落。`entries` 里的 `name` 写方块物品的 ID，`rolls: 1.0` 表示掉一个。

没有战利品表时，方块仍然能放置和挖掘，只是挖掉后什么都不掉。

### 挖掘标签

方块写了 `.requiresCorrectToolForDrops()`，还要告诉游戏哪些工具算“正确工具”。在 `data/minecraft/tags/block/` 下加两个标签。

镐可挖掘：

```text
data/minecraft/tags/block/mineable/pickaxe.json
```

```json
{
  "replace": false,
  "values": [
    "examplemod:example_block"
  ]
}
```

需要石质工具：

```text
data/minecraft/tags/block/needs_stone_tool.json
```

```json
{
  "replace": false,
  "values": [
    "examplemod:example_block"
  ]
}
```

这两个标签都放在 `minecraft` 命名空间下，因为它们在扩展原版标签。`values` 里写自己的方块 ID。

如果只写 `requiresCorrectToolForDrops()`，不写 `mineable/pickaxe`，游戏不知道镐是不是正确工具，方块挖掉后可能不掉落。如果不想强制工具，去掉 `.requiresCorrectToolForDrops()` 和这两个标签即可，空手也能挖。

## 启动游戏检查

先跑客户端：

```powershell
.\gradlew.bat runClient
```

进入游戏后，打开创造模式物品栏，应该能看到 `Example Mod` 标签页，里面有示例物品和示例方块。

也可以直接用命令测试，不依赖标签页：

```text
/give @s examplemod:example_item
/setblock ~ ~ ~ examplemod:example_block
```

检查顺序：

1. 物品能出现在背包，图标正常；
2. 方块能放在地上，六面纹理正常；
3. 用石镐挖方块，方块掉落自己；
4. 改成空手挖，方块应该不掉落；
5. 切换中文和英文，名称都能正常显示。

如果资源 JSON 改了但游戏里没变化，按 `F3 + T` 重载资源。Java 代码改了要重启 `runClient`。

专用服务端也建议跑一次：

```powershell
.\gradlew.bat runServer
```

方块和物品的注册代码在公共代码里，客户端和服务端都会加载。纹理和模型只在客户端用，服务端不会因为缺纹理崩，但注册代码里的客户端类引用会让服务端出问题。这一篇的代码没有引用客户端类，可以放心跑。

## 常见问题

**创造模式里找不到标签页**

先检查 `ModCreativeTabs.TABS.register(modEventBus)` 有没有写，再检查语言键是不是 `itemGroup.examplemod.example_tab`。标签页存在但显示原始键，通常是语言文件路径或键名错了。

**物品或方块不出现**

按顺序检查：

1. `ModItems.ITEMS.register(modEventBus)`、`ModBlocks.BLOCKS.register(modEventBus)` 是否都在主类构造器里；
2. ID 是否和资源路径一致；
3. `run/logs/latest.log` 里有没有注册失败或模型加载错误；
4. 是否在错误的包下建了类，导致主类根本没加载到。

**方块是紫黑格子**

方块纹理、方块模型或 blockstate 缺了一项。对照这三份文件：

- `assets/examplemod/blockstates/example_block.json`
- `assets/examplemod/models/block/example_block.json`
- `assets/examplemod/textures/block/example_block.png`

纹理路径不要带 `.png`，命名空间和路径都要小写。

**物品是紫黑格子**

物品模型或物品纹理缺了。检查：

- `assets/examplemod/models/item/example_item.json`
- `assets/examplemod/textures/item/example_item.png`

方块物品则检查 `models/item/example_block.json`，它的 `parent` 要指向方块模型。

**方块能放，挖掉不掉落**

先看 `data/examplemod/loot_table/blocks/example_block.json` 是否存在，路径里的 `loot_table` 是单数。再看 `mineable/pickaxe.json` 和 `needs_stone_tool.json` 是否把方块加进去了。

**方块放不下去**

方块物品没有注册，或者 `BlockItem` 的注册名和方块不一致。检查 `ModItems.EXAMPLE_BLOCK_ITEM` 是否存在，主类里 `ITEMS` 是否注册。

**启动时崩在注册对象上**

静态初始化阶段调用了 `.get()`。把需要提前引用的地方改成传 `Supplier` 或 `DeferredItem`，不要在字段初始化时取真实对象。

## 这一篇的检查清单

- [ ] `ModBlocks` 里有 `EXAMPLE_BLOCK`；
- [ ] `ModItems` 里有 `EXAMPLE_ITEM` 和 `EXAMPLE_BLOCK_ITEM`；
- [ ] 主类按方块、物品、标签页的顺序注册；
- [ ] `ModCreativeTabs` 里添加了两个物品；
- [ ] 物品模型、方块模型、blockstate、方块物品模型都存在；
- [ ] 两张 16×16 纹理存在；
- [ ] 中英文语言文件都有三个键；
- [ ] 战利品表在 `loot_table/blocks` 下；
- [ ] 镐挖掘和石质工具标签都已添加；
- [ ] `runClient` 里能拿到、放置、挖掉并掉落。

## 下一篇

这一篇把内容放进了注册表，也让它们能在游戏里出现。下一篇开始加配方和数据生成：用 `runData` 生成方块掉落、配方和标签，减少手写 JSON，再给方块加一个简单的交互或状态属性。

## 参考资料

- [NeoForge 官方文档：Items](https://docs.neoforged.net/docs/items/)
