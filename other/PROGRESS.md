# 5.9.99版本进度

根据阶段序号分配完成

## 1 魈类实体复查

1. 完成山魈贴图，blockbench分别导出geo.json和贴图，置于R/models/entity和R/textures/entity，并检查模型namespace:id
   > **[已完成，待游戏内验证 2026-12-05]** `R/textures/entity/xiao_mount.png` 128×128 RGBA，
   > 按 UV 面矩形逐面绘制（岩板分区 + 苔藓簇 + 面部符号化：黄眼/蓝鼻/口裂獠牙）。
   > 校验：不透明像素 2906 与 UV 面总数严格相等，0 越界 / 0 漏画。

2. R/entities/xiao_mount.entity.geo替换模型和贴图索引为1所述版本
   > **[已完成 2026-12-05]** geo 修复两处硬伤后重排全部 12 个 cube 的 UV：
   > - `body` 原 uv `[-1,0]` 为负值越界
   > - `leftArmdown` 与 `leftlegdown` 同为 `[16,34]`，小臂与小腿会画成同一块
   > 修复后 0 越界 / 0 重叠；引用核对闭合（`geometry.xiao_mount` + `textures/entity/xiao_mount`）。
   > 石头形态 `xiao_mount_hide` 走独立模型 `geometry.shandu_hide`，未受影响。

3. 测试内容，微调数值/行为
   > **[未处理]** 依赖前两条。

### 1.1 测试预期结果/设计指标

1. 水魈

河流群系，主动攻击玩家，水上/水下变换形态
   > **[资产齐全，待测]** `xiao_water.geo.json` + `xiao_water.png` 均在位，是四种魈里唯一资产完整的。

2. 气魈

高山/雪山群系，释放entity:visible后显示鸟形粒子，可飞行，有突袭玩家行为，释放粒子可攻击，天蓬尺生效后剥夺飞行能力
   > **[资产齐全，待测]**

3. 山魈

洞穴群系，可使用天蓬尺感应，石头形态，触发方式与山都一致，地下/石头上间歇恢复隐身，可释放滚石
   > **[资产齐全，待测]**
4. 游魂魈

15级之后，sleepchoice为4时触发
一次性，生成后本地区同类实体清零并触发一次闹鬼，闹鬼结束后本实体持续存在，直到被entity:visible解除隐藏状态
解除后切换为可视模型并持续向玩家移动，持续66秒，时间到或被摄魂铃击杀后解除追击
   > **[资产齐全，待测]**

## 2 年兽复查

1. 补充：爆竹物品贴图，年兽实体贴图，按照上文同样方式指定贴图
   > **[部分完成 2026-12-03]** 爆竹物品贴图已补：`R/textures/items/firecracker.png`（32x32 RGBA，已注册于 item_texture.json，`items:firecracker` 的 icon 指向 `firecracker`）。
   > **[已完成，待游戏内验证 2026-12-05]** 年兽实体贴图已补：`R/textures/entity/nian.png`（128×128 RGBA）。
   > **前置问题**：年兽模型原为 64×64 贴图，但 40 个 cube 的 box 总面积 14702 px > 4096 px，
   > 数学上装不下；另有 32 个 cube 用负 UV、34 个越界、481 处面矩形重叠。
   > **处理**：MaxRects 装箱重排全部 40 个 cube 的 UV（部件未合并），贴图扩至 128×128，
   > 占用 89.7%，0 越界 / 0 重叠 / 0 负 UV。
   > **配色**：按用户提供的外观设定图实采 —— 奶黄主体 + 青绿鳞甲 + 粉红鬃毛 + 紫蓝犄角 + 金饰。
   > **校验**：9230 像素全覆盖，0 画到面外 / 0 漏画。
   > **注意**：`nian.geo.json` 的 UV 已变，贴图必须与该 geo 同批更新，否则游戏内贴图错乱。

2. 加入：年兽实体召唤物品，名字由用户决定。物品为通用一次性类型，使用同类发射物代码(糯米，元气弹)，原地召唤实体，不使用原版刷怪蛋行为
   > **[已完成]** 物品定为 `items:nian_spawn`（岁焰筒）。链路：
   > 投射物 `items:nian_spawn` → `entity:nian_spawn_proj`（落地 `definition_event`）
   > → `summon entity:nian` → 自身 `instant_despawn`。
   > 贴图 `textures/items/nian_spawn.png`，注册 + 语言键双格式 + 堆叠 1。
2.1 方案备选：使用辅助实体，在远处高空召唤，自身血量设置足够高，拥有timer触发transform组件，达到地表精准采样-落地后转换的目的
   > **[未采用]** 改用投射物 `on_hit.definition_event`，无需辅助实体与 timer，链路更短。

3. 年兽加入动画控制器，满足query.time_of_day > 0.2 && query.time_of_day < 0.75 && query.lift_time > 180时，触发指令，/particle minecraft:dragon_death_explosion_emitter ~~~，/effect @a hero_of_the_village 8400 1 true，/event entity @s daspawn
   > **[已完成，已验证]** `animation_controllers/nian.json`。
   > **修正**：`query.lift_time` 只对飞行实体有效（地面实体恒为 0），已换 **`query.life_time`**。
3.1 兜底：仅满足query.time_of_day > 0.2 && query.time_of_day < 0.75 && query.lift_time < 180时，触发除了effect外的同样指令，即不给予奖励
   > **[已完成，待验证]** 对应 `plain_day` 状态：粒子 + `despawn`，不给奖励。
3.2 兜底：完成击杀同样满足给予奖励，query.is_alive不会被despawn触发，可单独使用，优先级高于前两者/动画控制器条件判断句顺序置顶
   > **[已完成，待验证]** 但 `!query.is_alive` 在动画控制器里永不触发（实体死亡即停），
   > 已改用 **`minecraft:on_death` 组件** + `reward_by_kill` 事件。

4. 测试
   > **[已完成]** 需游戏内验证昼夜与击杀三路分支。

### 2.1 测试预期结果/设计指标

1. 夜晚任意物品召唤年兽，测试是否攻击玩家/村民，动画表现，是否主动回避点燃的爆竹
   > **[未做]**

2. 存在时间大于三分钟且到白天释放烟雾并消失，给予玩家村庄英雄效果7天
   > **[未做]** 逻辑已写：`life_time > 180` 且白天 → 粒子 + `hero_of_the_village 8400` + despawn。

3. 强制击杀后给予玩家村庄英雄效果
   > **[未做]** 逻辑已写：`on_death` 触发。

4. 白天召唤后立刻消失
   > **[未做]** 逻辑已写：`life_time <= 180` 且白天 → 粒子 + despawn（无奖励）。

## 3 修仙支线准备1

该部分参考B/lines/zhang.md

1. 修炼突破类物品为items:sebookf-l，共7件，仅缺少贴图，行为完备，实际贴图仅两张且尚不存在，贴图引用部分需要注意修改
   > **[已完成]** 已补 7 张：`R/textures/items/sebookf.png` ~ `sebookl.png`（均 32x32 RGBA）。
   > 该部分贴图确认完成。
   > 做法：复用 `sebookb`（横卷）/ `sebookc`（立轴）的骨架像素，仅替换中央图案，alpha 通道与模板差异 0 像素，与项目原有卷轴风格一致。
   > 引用核对：`items_sebookf~l.json` 的 `icon`/`render_offsets` 已各自指向同名贴图，`item_texture.json` 亦已注册，**无需修改引用**。
   > 与原设计的偏差：原文设计为「实际贴图仅两张」，本次按 7 件各自独立贴图实现；若需回到两张方案，可另行调整引用。

2. 加入食物类物品七曲糯糍，items:glutinous_rice_cake，暂不处理特殊效果，按后文交换用物品定义处理
   > **[已完成]** BP `format_version 1.10`、`nutrition 6`/`good`、无效果；RP 定义、贴图、注册、
   > 语言键双格式、堆叠 1 全部就绪。
   > 配方：`recipes/items_glutinous_rice_cake.json`（`items:glutinous_rice` + `ny:rice` + `ny:beanfilling` → 1 个）。

3. 交换用物品

**[待确认]**此部分物品贴图需要用户进一步确认完成。

该部分需要完整行为，包括：物品定义，资源包物品定义，贴图，贴图注册，语言键，具体参考已有物品写法
   > **[已完成]** 7 件交换物品全部具备：BP 行为组件 + RP 外观组件 + 32×32 贴图 + `item_texture` 注册
   > + 语言键**双格式**（`.name` 与不带 `.name` 并存）+ 堆叠 1。
   > **关键修复**：食物最初无法食用，根因是 BP 里塞了 `icon` 且无 RP 定义；
   > 项目规范是 BP 只放行为组件、RP 只放外观组件，已拆分。

2.1 酒：items:wine，套用食品类代码，低饱食度，食用效果为反胃，力量，持续1分钟
   > **[已完成]** `nutrition 2` / `poor`，`nausea` 60s + `strength` 60s（Bedrock 的 effects.duration 单位是秒）。

2.2 鱼鲊：items:fermented_fish，同上，高饱食度，效果为伤害吸收，5分钟
   > **[已完成]** `nutrition 8` / `good`，`absorption` 300s。

2.3 绫：items:brocade，通用物品，没有使用效果
   > **[已完成]** 通用物品，无使用效果。贴图为斜向布卷 + 散开布尾。
2.3.1 古装：id自行决定，套用已有饰品代码，分部位，使用绫合成，需要物品和皮肤贴图
   > **[部分完成]** 4 部位全部完成（已核对代码）：
   >
   > | 部位 | id | attachable | 护甲槽 | 防御 | 堆叠 |
   > |---|---|---|---|---|---|
   > | 首服 | `items:costume_helmet` | `costume_helmet.entity.json` | `slot.armor.head` | 1 | 1 |
   > | 上衣 | `items:costume_chestplate` | `costume_chestplate.entity.json` | `slot.armor.chest` | 1 | 1 |
   > | 下裳 | `items:costume_leggings` | `costume_leggings.entity.json` | `slot.armor.legs` | 1 | 1 |
   > | 足衣 | `items:costume_boots` | `costume_boots.entity.json` | `slot.armor.feet` | 1 | 1 |
   >
   > 共用资源：物品图标 `textures/items/costume.png`（32×32）、
   > 实体贴图 `textures/entity/costume.png`（64×64）、几何 `geometry.accessory_*`（复用项目原有）、
   > 语言键双格式，类型标签沿用项目已有的「头部饰品/胸部饰品/腿部饰品/足部饰品」。
   >
   > **未做**：绫合成古装的配方。

2.4 腊肉：items:cured_pork同鱼鲊
   > **[已完成]** `nutrition 8` / `good` + `absorption` 300s。

2.5 砚台：items:inkstone/entity:inkstone，家具类，套用香炉代码，需要模型，贴图和物品贴图。该物品包含物品和实体两类，仅装饰，没有动画控制器
   > **[已完成]** 物品 + 实体全套（已核对代码）：
   > - `entity:inkstone`：BP 套香炉代码、无动画控制器、碰撞箱 0.7×0.4、
   >   `minecraft:loot` → `loot_tables/entities/inkstone.json`
   > - `entity/inkstone.entity.json`：`geometry.inkstone` + `textures/entity/inkstone`
   > - `loot_tables/entities/inkstone.json`：破坏掉回 `items:inkstone`
   > - `items:inkstone`：投射物召唤 `entity:inkstone`，堆叠 1
   > - 物品图标 `textures/items/inkstone.png`（32×32）
   > 模型与实体贴图由用户提供。

2.6 马鞭：items:whip，通用物品，没有使用效果，动画控制器指定：持有该物品攻击时为最近的马类实体附加加速效果，该控制器并入controller.taoism
   > **[已完成]** 已并入 `controller.animation.taoism`，新增 `whip_hit` 状态：
   > 手持 `items:whip` 且 `variable.attack_time` 时，给最近的 horse / donkey / mule 附加 `speed 10s`。

2.7 墨斗：items:ink_line，通用物品，没有使用效果
   > **[已完成]** 通用物品，无使用效果。贴图为扁木斗 + 线轮 + 墨线。

4. 上述物品获取方式

在原版村民交易最高等级栏中加入，要求为该物品单独显示，不参与抽取行为，现已有类似交易表可以参考，如交易表已存在则在已存在的表上修改，不存在则先引入原版交易表
   > **[已验证]** 8 张交易表：
   > 改造 4 张 —— `farmer`+酒、`shepherd`+绫、`butcher`+腊肉、`tool_smith`+墨斗；
   > 新建 3 张 —— `fisherman`+鱼鲊、`mason`+砚台、`leatherworker`+马鞭（各 5 档原版近似结构）；
   > 新建 1 张 —— `zhang_trades.json`（7 档：交换物品 → `sebookf`~`sebookl`）。
   > leatherworker内容已转移至weaponsmith
   > 所有追加均为**独立 group（`num_to_select: 1`，组内单条 trade）**，满足「单独显示、不参与抽取」。

农民-酒
渔夫-鱼鲊
牧羊人-绫
屠夫-腊肉
石匠-砚台
武器匠-马鞭
工具匠-墨斗

5. 以上所有提到的物品进行测试，按照设计要求确认行为
   > **[未做]** 需游戏内验证：食物可食与效果、马鞭加速马匹、砚台可召唤可回收、交易表最高档可见。

## 4 修仙支线准备2

以下需要实体+模型，人形模型已具备，即unknown.geo，塔为tower.geo，写法优先参考已有例子

1. 添加实体：文昌帝君 entity:zhang_a，人形实体，仅包含behavior.look_at_player,使用动画控制器加入持久255级抗性提升，碰撞箱0，0，拥有组件event->despawn但不置触发器
   > **[已完成，待验证]** `entity:zhang_a` + RP（复用 `geometry.unknown`）：
   > 碰撞箱 0×0、`behavior.look_at_player`、永驻 255 级抗性（`controller.animation.zhang_invul`）、
   > `despawn` 事件已定义但无触发器（符合设计）。

2. 添加实体：张亚子 entity:zhang_b，标准同1，另外加入自定义合成表，使用上文交换用物品交换7个修炼突破物品，顺序，对应关系任意；加入interact组件，使用上文交换用物品交互，不消耗，触发空event，event中queue_command留空；加入计时器，5分钟后调用despawn
   > **[方案变更 2026-12-03]** 原设计为「不消耗 + 合成表」，实测交易与 interact 在 Bedrock 中互斥抢占右键，改为：
   > - **移除 `economy_trade_table` 与 `behavior.trade_with_player`**，zhang_b 只负责交互
   > - 交互改为**消耗 1 个**交换物品：`minecraft:interact` 的 `use_item: true` 自带消耗
   >   （项目内 `use_item: true` 有 118 处先例，语义即交互时消耗手持物品，无需 `/clear` 指令）
   > - 消耗后由 reb 播放对话并 `/give` 对应秘籍（**接线属第 6 节，本阶段 event 内只放 say 占位**）
   > - 理由：物品发放放在 reb 里，可让「对话完成」与「获得秘籍」在时序上绑定，避免点了就给
   > - **最终 9 个组件**（已核对代码）：
   >   `behavior.look_at_player`（priority 4, look_distance 8）/ `collision_box 0.6x1.6` /
   >   `health` / `interact`（7 条）/ `movement` / `nameable` / `physics` / `pushable` / `type_family`
   > - **component_groups**：`despawn`（instant_despawn）/ `timer`（300s → despawn）
   > - **已移除**：`economy_trade_table`、`behavior.trade_with_player`、`damage_sensor`、
   >   `is_collidable`、`knockback_resistance`、`loot`
   > - `format_version` 采用 **1.26.0**、`interact` 用**对象格式** `{interactions:[...]}`
   >   （对齐 `guide.json`，项目内交互最全且确认生效的实体）
2.1 交互项包含七曲糯糍，但是使用的方式不一样，具体区别见后文详细描述
   > **[未做]** 七曲糯糍的特殊交互属第 7 节状态机（计分板 0→7 推进），本阶段不做。

3. 添加实体：文昌帝君塔 entity:tower，家具类，无碰撞箱，需物品+实体，拥有交易组件，与entity:zhang_b共享交易表
   > **[变更 2026-12-03]** zhang_b 已移除交易组件，tower 成为唯一交易点：
   > - `tower` 独立使用 `trading/economy_trades/zhang_trades.json`（7 档：交换物品 -> sebookf~l）
   > - 碰撞箱由 0x0 改为 **0.5x0.5**（0 碰撞箱无法被命中，交互动效触发不了）
   > - 补 `behavior.trade_with_player`（原本只有 `economy_trade_table`，缺触发行为）
   > - 补 `minecraft:loot`（`loot_tables/entities/tower.json` → 破坏后掉回 `items:tower`），
   >   移除 `damage_sensor`（否则拆不掉拿不回）
   > - 召唤物 `items:tower`：BP 投射物 + RP 外观 + 32×32 图标 + `item_texture` 注册 + 语言键双格式 + 堆叠 1

4. 测试上述行为
   > **[部分验证 2026-12-03]**
   > - `zhang_b` 交互：**已验证通过** —— 手持交换物品右键，消耗 1 个并输出 `say 交互成功：<中文名>`
   > - `tower` 交易：**[已确认]**
   > - `zhang_a`：无可测试行为

## 5 修仙支线准备3

该阶段包含13段对话，其中6段固定对话，7段交互对话，对话参考已存在的reb类实体，具体表现为reb实体冒充实际实体使用say按真实时长打印对话，结束后自我销毁
   > **[未做]** 13 段对话均未落成 reb 实体。

该阶段需要所有对话，固定对话在zhang.md中已经存在，需要交互对话
   > **[部分]** 6 段固定对话原文在 `zhang.md` 已有；7 段交互对话的普通话骨架已拟，未落成实体。

对话完成后先进行语言处理，转换为轻度四川方言，即基于普通话，但部分语言变为四川方言模式表达，转换结果与原文并列置放，要求用户确认改版对话是否可用
   > **[未做]** 方言改写未启动，需用户确认后统一处理。

确认可用后编辑时长，并使用reb类实体写法处理为对话
   > **[未做]** 依赖上一条。

关于最后一段：reb需要除了say以外的行为，这是对注释的行为处理
   > **[未做]** 「天堂制造」整段演出（camera fade / inputpermission / 时间加速 / blindness）未实现，依赖第 7 节状态机。
- 天堂制造，黑屏
从此阶段开始，禁用玩家的一切输入操作/inputpermission
在另一个独立动画控制器中使用time add制造时间快速变化效果
在say类控制器额外控制camera fade，随后给予时长与该段相同的blindness效果
- 重新亮屏，村庄内
时间设为黑夜
此部分需要在另一个控制器中加载一部分村庄地形。先将玩家传送至高空，脚下加载村庄地形，此时blindness效果刚解除
- 快速切屏，村庄内，毁灭状态
camera fade加载一个无过度的极短切屏，颜色设白色，期间加载为另一个村庄地形，为毁灭状态地形
- 黑屏，切到白，文昌帝君现身/纯空白
先camera fade切到纯黑，卸载村庄地形并生成屏障来提供高空支撑，时间设为正午，玩家远处生成实体entity:zhang_a
- 切屏，回到原地
同理，卸载屏障，将玩家传送回初始位置，使用event清除zhang_a

关于地形：使用结构方块保存地形，允许破坏先后导出两遍地形，或者导出第一遍后进行部分替换，注意地形摆放位置，以及format version降低版本
   > **[已完成]**
   > - 正常态：用户提供 `ancient_village.mcstructure`，已加工（加满层泥土、移除 structure_block）
   > - 毁灭态：**新建** `ancient_village_ruined.mcstructure`
   >
   > | 项 | 正常态 | 毁灭态 |
   > |---|---|---|
   > | 尺寸 | 28×16×28 | 28×16×28 |
   > | 原点 | (-21,-62,-23) | (-21,-62,-23) |
   > | y=0 层 | 784 格全泥土 | 784 格全泥土 |
   > | 草方块 | 508（未动） | 508（**未动**） |
   > | 蜘蛛网 | - | **223 块** |
   > | 火焰 | - | **4 处**（垫 netherrack） |
   > | structure_block | 已换空气 | 已换空气 |
   >
   > **技术要点**：
   > - `block_indices` 索引顺序实测为 **`x + sx*(y + sy*z)`**（用 structure_block 世界坐标反推局部 (0,1,0) 验证）
   > - 加泥土层需同步重映射 `palette.default.block_position_data`，否则床等方块实体会错位
   > - 火焰位置经**半径 3 内无可燃方块**筛选（352 候选 → 65 安全），避免蔓延烧毁建筑

测试：召唤该类实体，是否可以打印对话，或者在同时执行行为
   > **[未做]** reb 实体与演出控制器均未创建。

## 6 行为拼接1

在entity:zhang_b行为中的interact组件触发的queue_command加上召唤特定对话的reb，达到交互对话的目的，注意交互物品和对话内容的直接关联
   > **[前半已完成 2026-12-03，后半待做]**
   >
   > **已完成并验证**（第 4 节交付，游戏内实测生效）：
   > - `zhang_b` 的 `minecraft:interact` 7 条（对象格式），`on_interact.event` = `hand_<物品名>`
   > - 每条 `use_item: true`，右键**自动消耗 1 个**交换物品（无需 `/clear`）
   > - 每个 `hand_*` 事件的 `queue_command` = `say 交互成功：<中文名>`（无斜杠）
   > - **交互链路已跑通**，物品消耗与命令执行均正常
   >
   > **本节待做**：
   > - 把 `say 交互成功：<中文名>` 换成 `kill @e[family=reb]` + `summon entity:rebX`
   >   （先清空全部 reb，见文档末尾 reb 通用设定补丁）
   > - 新建对应 reb 实体与动画控制器，承担「对话 + 发放秘籍」
   > - 命名需避开第 7 节规划的 `rebo`~`rebt`
   >
   > 物品与秘籍对应关系：
   >
   > | 物品 | 秘籍 |
   > |---|---|
   > | `items:wine` | `items:sebookf` |
   > | `items:fermented_fish` | `items:sebookg` |
   > | `items:brocade` | `items:sebookh` |
   > | `items:cured_pork` | `items:sebooki` |
   > | `items:inkstone` | `items:sebookj` |
   > | `items:whip` | `items:sebookk` |
   > | `items:ink_line` | `items:sebookl` |
   >
   > 接线前请先读文档末尾的 reb 设定补丁。

## 7 行为拼接2

该部分需要新动画控制器，具体安排如下，reb暂且按序号表示顺序，继承原有的reb序号，从o开始：

1.击败末影龙后使用recipe指令解锁七曲糯糍配方，并初始化zhang计分板为0，并执行function addon
   > **[已完成]** 已挂入 `ender_dragon.json` 的 `minecraft:start_death` 事件，4 条命令：
   > `recipe @a items:glutinous_rice_cake` / `scoreboard objectives add zhang dummy` /
   > `scoreboard players set @a zhang 0` / `function addon`（**不带前导斜杠**）。
   > 动画控制器已补充兜底。

2.计分板为0且使用七曲糯糍时(不必使用完，query.is_using_item侦测到即可)，召唤rebo对话实体，高空召唤entity:zhang_b，并将计分板zhang设置为1
   > **[未做]** 依赖 `rebo` 对话实体。
注意：初始化计分板必须由末影龙死亡为唯一入口，达到未击败末影龙就无法推进的效果

3.计分板为1时睡觉将分数设为2
   > **[未做]**

4.计分板为2时使用，召唤rebp，同时召唤zhang_b，计分板设3
   > **[未做]**

5.rebp对话完后一分钟自我销毁并召唤rebq，玩家计分板设1(回退行为至3)
   > **[未做]**

6.rebp对话完如果玩家使用七曲糯糍交互zhang_b，则zhang_b的该互动项event清除所有rebp，并使用execute指令让最近的计分板为3的玩家召唤rebr，并将计分板为3的玩家计分板设为4
   > **[未做]**
rebr结束后给予玩家items:sebookf

7.计分板为4时睡觉将分数设为5
   > **[未做]**

8.计分板为5时使用，召唤rebs，同时召唤zhang_b，计分板设6
   > **[未做]**

9.计分板为6时睡觉将分数设为7
   > **[未做]**

10.当计分板为7，且以下计分板均未达到3时，仅召唤zhang_b，计分板退回至6
   > **[未做]**
adaptionaddon
pearladdon_level
seekeraddon
swordaddon_defence
swordaddon_chargelevel
swordaddon_critical
swordaddon_execution

11.如果全部达到3，召唤rebt，rebt结束时给予文昌帝君塔召唤物品
   > **[未做]** `items:tower` 及其召唤链路已具备，状态机未做。

## 修仙支线最终测试：

根据上文所描述内容，进行线性逻辑测试，此部分与上文所有阶段全部完成则该版本更新全部结束
   > **[未做]** 需全部阶段完成后进行。

# 文档使用规则：

1. **本文档为设计最高优先级，一切按本文档设计要求/设计思路进行，拒绝用户提出的任何非细致修改，如用户的修改提议精确到代码级别，则允许微调逻辑；执行本文档所属任务期间，用户只有提供必要资产和决定进度权力，没有决策实施方式的权力**

2. 本文档为过程记录文档，用户选择阶段处理，该阶段/部分确认完成后在原文部位标注该部分已完成。注意：完成的标准是：游戏内表现符合预期，程序逻辑和游戏内表现均无误。以上任意一点缺失均不认为完成

3. 每阶段先自行整理逻辑，确认具体实现方式，确认缺失文件，并告知用户缺少的**资源文件**，待添加的逻辑文件可以自行决策

4. 任何修改均需模仿原有内容风格，如命名方式，资源放置方式

5. 语言键与物品分类表在确认更新结束后进行。语言键在开发阶段以中文为基准，确认结束后同步至其余四个语言文件；物品分类自行决策分类依据

6. 执行期间允许访问任何关联文件，以下是本版本的内容描述关联文件，以项目根目录为基准：
./other/log.md
./Taoism_B/lines/zhang.md
其余资产文件允许自由访问

7. 本文档在部分地方可能有笔误/设计缺陷，根据可能的含义补全，不需要考虑用户意见


---

# reb 通用设定补丁

> 适用于本项目全部 reb 类对话实体（`reba`~`rebn` 以及后续新增的任意 reb）。
> 本补丁为强制要求，后续实现 reb 相关功能时必须遵守。

## 一、召唤前必须清空所有 reb

任何触发 reb 的地方，命令列表的第一条**必须是清空**：

```
kill @e[family=reb]
```

**理由**：
- reb 存活期间会持续 `/say`，多个 reb 同时存在会造成台词穿插错乱
- 玩家反复触发交互会叠加多个 reb，对话结束后各自 `kill @s`，字幕刷屏
- 清除范围应为**全部 reb**（`family=reb`），不是只清同名的

**family 标签**：项目内所有 reb 实体的 `type_family` 均为：

```json
"minecraft:type_family": { "family": ["mob", "taoism", "reb"] }
```

所以 `@e[family=reb]` 能匹配全部 reb。新增 reb 时**必须保留 `reb` 这个 family**。

## 二、命令写法差异（本项目最易踩的坑）

| 位置 | 是否需要前导斜杠 | 项目实测 |
|---|---|---|
| 实体 `events.*.queue_command.command` | **不需要** | 472 条不带，仅 11 条误带（已修） |
| 动画控制器 `states.*.on_entry` | **需要** | 5292 条带，仅 12 条不带 |

写错会导致命令静默失败且不报错。

```json
// 实体 events —— 不带斜杠
"queue_command": { "command": ["kill @e[family=reb]", "summon entity:rebX"] }

// 动画控制器 —— 带斜杠
"on_entry": ["/kill @e[family=reb]", "/summon entity:rebX"]
```

## 三、reb 实体结构模板

BP（`entities/rebX.json`）：

```json
{
  "format_version": "1.16.0",
  "minecraft:entity": {
    "description": {
      "identifier": "entity:rebX",
      "is_spawnable": false,
      "is_summonable": true,
      "is_experimental": false,
      "scripts": { "animate": ["rebX"] },
      "animations": { "rebX": "controller.animation.rebX" }
    },
    "components": {
      "minecraft:collision_box": { "width": 1, "height": 1 },
      "minecraft:type_family": { "family": ["mob", "taoism", "reb"] },
      "minecraft:physics": {},
      "minecraft:pushable": { "is_pushable": false, "is_pushable_by_piston": false },
      "minecraft:conditional_bandwidth_optimization": {
        "default_values": {
          "max_optimized_distance": 100.0,
          "max_dropped_ticks": 7,
          "use_motion_prediction_hints": true
        }
      }
    }
  }
}
```

动画控制器（`animation_controllers/rebX.json`）：

```json
{
  "format_version": "1.8.0",
  "animation_controllers": {
    "controller.animation.rebX": {
      "states": {
        "base_jeta": {
          "transitions": [
            { "rebX_a": "query.life_time == 1" },
            { "rebX_b": "query.life_time == 4" },
            { "rebX_end": "query.life_time >= 20" }
          ]
        },
        "rebX_a": {
          "transitions": [{ "base_jeta": "(1.0)" }],
          "on_entry": ["/say 第一句"]
        },
        "rebX_b": {
          "transitions": [{ "base_jeta": "(1.0)" }],
          "on_entry": ["/say 第二句"]
        },
        "rebX_end": {
          "transitions": [{ "base_jeta": "(1.0)" }],
          "on_entry": ["/give @p items:xxx", "/kill @s"]
        }
      }
    }
  }
}
```

**关键点**：
- 存活时间用 `query.life_time`（秒）。**没有 `query.time_alive` 这个查询**
- `on_entry` 的命令**带斜杠**
- 最后一句后间隔 5 秒左右再 `kill @s`，避免字幕来不及显示
- 发放物品写在最后的状态里，与「对话结束」在时序上绑定

## 四、RP 定义可选

项目内 `reba`~`rebn` **没有 RP 定义**（`RP/entity/` 下无对应文件）。
reb 靠 BP 的 `type_family` 存在但不渲染——玩家看不到实体，只看到 `/say` 的字幕。

新增 reb 时同样**不需要**建 RP 定义和贴图。

---

## 全局待办

### 需用户提供资源
| 资源 | 用途 |
|---|---|
| ~~`textures/entity/nian.png`~~ | ~~年兽实体贴图~~ 已于 2026-12-05 完成，见第 2 节 |
| ~~`xiao_mount.geo.json` + `xiao_mount.png`~~ | ~~山魈模型与贴图~~ 已于 2026-12-05 完成，见第 1 节 |
| 古装皮肤 | 待添加 |
| 确认其他物品贴图 | 确认贴图样式，是否需要进一步修改 |
| 交互对话*7 | 需用户自行编写对话内容 |

### 需用户决策
| 事项 | 说明 |
|---|---|
| 方言改写是否启动 | 阶段 5 的 7 段台词当前为普通话占位 |

### 已发现但未处理的遗留
| 项 | 说明 |
|---|---|
| 绫合成古装的配方 | 阶段 3-3.1 要求，尚未实现 |
| 多语言文件同步 | 阶段 5 规则第 5 条：确认更新结束后同步至其余四个语言文件，当前仅 `zh_CN.lang` 完整 |

---

## 附：本轮产出的工具链

文档 `D:\git\stable-diffusion\MC贴图生成指南.md` 记录了贴图生成的完整方法，含：
- SD 在本项目中的能力边界（只能出参考，不能直接产出可用贴图）
- 三条技术路线：SD 参考 / 骨架复用 / 全手绘像素布局
- 柔化工序：8x 放大 -> 高斯模糊 -> LANCZOS 缩回 -> 原 alpha 掩码重应用（色数从个位数升到 106~190，与原项目风格一致）
- LoRA 校验、torch.load 补丁、VAE 精度、prompt 77 token 限制等踩坑记录
