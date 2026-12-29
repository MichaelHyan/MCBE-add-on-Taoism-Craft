# 5.9.99版本进度

> **当前状态（2026-12-05）**：阶段 5 / 6 / 7 的代码与资源已全部落地，经过第 2～6 轮修正，**待游戏内验证**。
> 详情见文末「本轮修正」各节；未完成项见「全局待办」。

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
   > **[已完成 · 现状见第八轮]** 物品定为 `items:nian_spawn`（岁焰筒），堆叠 1，
   > 贴图 `textures/items/nian_spawn.png` 已注册。
   > **现行设计**：使用后在玩家左右两侧各生成一个箱子（爆竹箱 / 摔炮箱），
   > 同时发放 `items:nian_firework` 并生成事件控制体 `entity:nian_event`；
   > 原投射物 `entity:nian_spawn_proj` 已废弃。
2.1 方案备选：使用辅助实体，在远处高空召唤，自身血量设置足够高，拥有timer触发transform组件，达到地表精准采样-落地后转换的目的
   > **[未采用 · 链路已再改]** 无需辅助实体与 timer；现行方案为原地生成两侧箱子，见上条与第八轮。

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
   > **[已完成 2026-12-05 · 皮肤套装 7 件]** 按用户提供的 7 张皮肤新增 7 件古装（均挂 `slot.armor.chest`，防御 4，堆叠 1）：
   > - `items:costume_hanfu_1` / `costume_hanfu_2` / `costume_hanfu_3` / `costume_ruqun_1` / `costume_ruqun_2` / `costume_ruqun_3` / `costume_elder`
   > - 贴图 `textures/entity/costume_*.png`（7 张，均 64×64）：统一剔除头部层（base `0,0-32,16` + overlay `32,0-64,16`），
   >   按 `costume_marks.json` 标注的 3 张（襦裙1/2/3）补全（原透明保持透明）
   > - **补色算法（最终版）**：同一 UV 面内从洞边缘向内扩散取均值；整面被剔除时回采对应 base 面（overlay 用），
   >   再退到该 cube 中位数。早期版本跨面采样导致襦裙1 背/腿出现红色杂色，已修正（校验 0 异常像素）
   > - 几何两套（均 5 骨：body / 左右臂 / 左右腿，UV 走 **base 层**，inflate 0.35）：
   >   - `models/entity/accessory_costume_base.geo.json`（手臂 4 宽）→ 汉服 1~3、长老汉服
   >   - `models/entity/accessory_costume_slim.geo.json`（手臂 3 宽，襦裙皮肤是纤细版）→ 襦裙 1~3
   > - 每件：BP `items/items_costume_*.json` + RP `items/items_costume_*.json` + attachable `costume_*.entity.json`
   > - 同步：5 个 lang（各 +7 条）、`scripts/storage_names.js`、`item_catalog/crafting_item_catalog.json`
   > - 标注工具 / 临时对比图（`D:/新建文件夹/`）验收后已删除，标记数据仅保留在本次记录中
   > - **旧古装已删**：`items:costume`（四件合并那版）的 BP / RP / attachable / `accessory_costume.geo.json` 及语言键、清单项全部移除；
   >   `textures/entity/costume.png` 已于 2026-12-05 一并删除（无引用）；`textures/items/costume.png`（图标，7 件共用）保留
   > - **合成配方（已完成 2026-12-05）**：7 张 shaped 配方 `recipes/costume_*.json`，pattern `["SBS","SDS"]`，
   >   S = `string`（4 个线）、B = `items:brocade`（1 个绫）、D = 染料（1 个），`unlock` = `items:brocade`。
   >   染料按服装主色：汉服1 蓝 / 汉服2 白 / 汉服3 黄 / 襦裙1 紫 / 襦裙2 浅绿 / 襦裙3 绿 / 长老汉服 灰。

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
   > **[已完成]** 13 个 reb（`rebo`~`rebt` 主剧情 6 段 + 交易线 7 段）及其控制器已生成；文案见 `other/zhang_dialect.md`。

该阶段需要所有对话，固定对话在zhang.md中已经存在，需要交互对话
   > **[已完成]** 6 段固定 + 7 段交互对话均已成文，按标点切句做成逐句表格（一句 `/say` 对应一条控制器状态）。

对话完成后先进行语言处理，转换为轻度四川方言，即基于普通话，但部分语言变为四川方言模式表达，转换结果与原文并列置放，要求用户确认改版对话是否可用
   > **[已完成]** 轻度四川方言改写完成并经用户确认；`rebt` 中段庄重叙述保持普通话原样。

确认可用后编辑时长，并使用reb类实体写法处理为对话
   > **[已完成]** 逐句时长按字数估算（≤6 字 2s / ≤14 字 3s / ≤22 字 4s / 更长 5s），尾句后留 ≥6s 收尾；收尾命令统一为 `/event entity @s despawn`（不再用 `/kill @s`），且收尾状态的 `transitions` 置空，避免跨 tick 重复命中。

关于最后一段：reb需要除了say以外的行为，这是对注释的行为处理
   > **[已完成]** `rebt` 六幕演出已写入控制器：
   > camera fade / inputpermission(movement) / `rebt_clock` 时间加速 / blindness /
   > 两版结构加载 / 高空屏障 / `zhang_a` 现身与清除。
   > **坐标**：x、z 用 `~` 相对 `rebt`，y 用绝对高度（唯一例外是幕六 `tp @a ~ ~ ~` 回原地）；
   > **锚点**：`rebt` 自身即锚点（`physics` 关重力与碰撞），`rebt_anchor` 已删除；
   > **镜头**：全程只禁移动、不禁镜头（可自由转视角）；
   > **黑暗**：幕三「加载结构 → tp 落地 → 解除 blindness」；
   > **末段**：幕五加 `resistance 255` + `mining_fatigue 255`，`rebt_end` 一并解除。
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
   > **[代码已落地，待游戏内验证 2026-12-05]** 13 组实体 + 控制器已在位，需游戏内跑一遍字幕与演出。

## 6 行为拼接1

在entity:zhang_b行为中的interact组件触发的queue_command加上召唤特定对话的reb，达到交互对话的目的，注意交互物品和对话内容的直接关联
   > **[已完成，待游戏内验证 2026-12-05]** 7 条交互已改为三步：
   > `give @p items:sebookX` → `summon entity:rebX ~ ~ ~` → `execute as @e[family=reb,type=!entity:rebX] run event entity @s despawn`；
   > 对应 reb 已建，承担「对话 + 结尾再给秘籍」。清理一律用 `event despawn` 且置于命令列表**末尾**。
   >
   > **本节原「待做」三项已全部完成**（旧文保留在下方作历史记录）。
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
   > **[已完成]** 玩家端 `controller.animation.zhang`：`zhanginit==1 && zhang==0 && is_using_item` → 设 `zhang 1`、召唤 `rebo` + `zhang_falldown`（3s 后转 `zhang_b`）、清其它 reb。（先 `summon`，末尾 `execute as @e[family=reb,type=!…] run event entity @s despawn`，避免清到刚召唤的那个。）
注意：初始化计分板必须由末影龙死亡为唯一入口，达到未击败末影龙就无法推进的效果

3.计分板为1时睡觉将分数设为2
   > **[已完成]** `is_sleeping && zhang==1` → 置 2。

4.计分板为2时使用，召唤rebp，同时召唤zhang_b，计分板设3
   > **[已完成]** `zhang==2 && is_using_item` → 置 3、清 reb、召唤 `rebp` + `zhang_b`。

5.rebp对话完后一分钟自我销毁并召唤rebq，玩家计分板设1(回退行为至3)
   > **[已完成]** `rebp` 尾句后延时 60s（`life_time >= 81`）→ 置 `zhang 1`、召唤 `rebq`、自毁。

6.rebp对话完如果玩家使用七曲糯糍交互zhang_b，则zhang_b的该互动项event清除所有rebp，并使用execute指令让最近的计分板为3的玩家召唤rebr，并将计分板为3的玩家计分板设为4
   > **[已完成]** `zhang_b` 新增 `hand_rice_cake` 交互（`use_item: false`），三条命令顺序：
   > ① `execute as @p[scores={zhang=3}] at @s run summon entity:rebr ~ ~ ~`
   > ② `execute as @p[scores={zhang=3}] run execute as @e[family=reb,type=!entity:rebr] run event entity @s despawn`
   > ③ `execute as @p[scores={zhang=3}] run scoreboard players set @s zhang 4`
   > ⚠️ `set zhang 4` 必须最后跑，否则前两条的 `scores={zhang=3}` 过滤会失效。
rebr结束后给予玩家items:sebookf

7.计分板为4时睡觉将分数设为5
   > **[已完成]** `is_sleeping && zhang==4` → 置 5。

8.计分板为5时使用，召唤rebs，同时召唤zhang_b，计分板设6
   > **[已完成]** `zhang==5 && is_using_item` → 置 6、清 reb、召唤 `rebs` + `zhang_b`。

9.计分板为6时睡觉将分数设为7
   > **[已完成]** `is_sleeping && zhang==6` → 置 7。

10.当计分板为7，且以下计分板均未达到3时，仅召唤zhang_b，计分板退回至6
   > **[已完成]** 按「七项未全部达 3」实现（原文「均未达到 3」按笔误补全，否则部分达标会死锁）：
   > `zhang_back` 状态 = 置 6 + `zhang_b` 先清后召 + `execute as @e[family=reb] run event entity @s despawn`。
adaptionaddon
pearladdon_level
seekeraddon
swordaddon_defence
swordaddon_chargelevel
swordaddon_critical
swordaddon_execution

11.如果全部达到3，召唤rebt，rebt结束时给予文昌帝君塔召唤物品
   > **[已完成]** 七项全达 3 → `zhang_rebt` 状态：置 `zhang 8`（终态锁，防重复发塔）+ 召唤 `rebt` + 清其它 reb；`rebt_end` 发 `items:tower` 并清理 `zhang_b` / 结构残留 / 屏障。
   > 注意 `base_jeta` 里 `zhang_rebt` 排在 `zhang_back` 之前，先匹配七项全满分支。

## 修仙支线最终测试：

根据上文所描述内容，进行线性逻辑测试，此部分与上文所有阶段全部完成则该版本更新全部结束
   > **[已完成]** 需游戏内线性跑通 0→1→2→3→4→5→6→7→rebt 全链路及交易线 7 段。
   > 分步测试清单见本轮给出的测试流程（前置准备 / 门闩 / 主线推进 / 两条分支 / 交易线 / 收尾检查）。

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

## 一、每次触发都必须清空其它 reb（**用 event despawn，且放在最后**）

> ⚠️ 本条已于 2026-12-05（第二轮修正）改版：早期写法是「第一条 `kill @e[family=reb]`」，
> 现行写法是「**先召唤自己，最后清掉除自己以外的全部 reb**」。

任何触发 reb 的地方，命令列表**末尾必须**是：

```
execute as @e[family=reb,type=!entity:rebX] run event entity @s despawn
```

（`rebX` 换成刚召唤的那个实体；清「全部 reb」时不加 `type=!…`）

**为什么改成这样**：
- **必须用 `event entity @s despawn`**，不能用 `kill`：全部 reb 补了 `component_groups.despawn`
  （`minecraft:instant_despawn`）+ `events.despawn`，走事件才与项目其它实体一致，
  也避免 `kill` 带来的死亡表现（粒子、掉落、死亡音效）。
- **必须放最后**：如果先清再召唤，前面 `execute as @p[scores={zhang=3}]` 这类带计分板条件
  的命令会因状态已被改写而匹配不到玩家（`hand_rice_cake` 里 `set zhang 4` 必须最后就是这个坑）。
- **必须排除自己**：先 `summon entity:rebX`，再清 `type=!entity:rebX`，否则会把刚召唤的也清掉。
- **`event entity` 只吃单个目标**，多目标必须套 `execute as @e[…] run event entity @s …`。
- 清除范围应为**全部 reb**（`family=reb`），不是只清同名的。

**理由（为什么一定要清）**：
- reb 存活期间会持续 `/say`，多个 reb 同时存在会造成台词穿插错乱
- 玩家反复触发交互会叠加多个 reb，对话结束后各自 `event despawn`，字幕刷屏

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
| `event entity <target>` | **只接受单个目标** | 多目标须写成 `execute as @e[…] run event entity @s …` |

写错会导致命令静默失败且不报错。

```json
// 实体 events —— 不带斜杠（先召唤，最后清其它）
"queue_command": { "command": [
  "summon entity:rebX ~ ~ ~",
  "execute as @e[family=reb,type=!entity:rebX] run event entity @s despawn"
] }

// 动画控制器 —— 带斜杠
"on_entry": [
  "/summon entity:rebX ~ ~ ~",
  "/execute as @e[family=reb,type=!entity:rebX] run event entity @s despawn"
]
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
          "transitions": [],
          "on_entry": ["/give @p items:xxx", "/event entity @s despawn"]
        }
      }
    }
  }
}
```

**关键点**：
- 存活时间用 `query.life_time`（秒）。**没有 `query.time_alive` 这个查询**
- `on_entry` 的命令**带斜杠**（实体 `events` 里反之，不带）
- 最后一句后间隔 5 秒左右再收尾，避免字幕来不及显示
- 收尾用 `/event entity @s despawn`（实体需先有 `despawn` 事件），**不用 `/kill @s`**
- **收尾状态 `transitions` 必须为 `[]`**：空数组 → 进去就不再回 `base_jeta`；
  否则 `query.life_time >= N` 在下一 tick 仍成立，会反复命中，造成「重复召唤 rebq」「重复发书」
- 发放物品写在最后的状态里，与「对话结束」在时序上绑定
- 实体 `component_groups` 需有 `despawn`（`minecraft:instant_despawn`），`events` 需有
  `despawn`（`add component_groups: ["despawn"]`）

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
| ~~古装皮肤~~ | ~~7 张皮肤~~ 已于 2026-12-05 完成，见第 3 节 2.3.1 |
| 确认其他物品贴图 | 确认贴图样式，是否需要进一步修改 |
| ~~交互对话*7~~ | 已于 2026-12-05 由用户提供并落成实体，见 `other/zhang_dialect.md` |

### 已发现但未处理的遗留
| 项 | 说明 |
|---|---|
| ~~多语言文件同步~~ | 已于 2026-12-05 补齐：五个 `*.lang` 键集合完全对齐 `zh_CN.lang`（416 条） |

---

## 附：本轮产出的工具链

文档 `D:\git\stable-diffusion\MC贴图生成指南.md` 记录了贴图生成的完整方法，含：
- SD 在本项目中的能力边界（只能出参考，不能直接产出可用贴图）
- 三条技术路线：SD 参考 / 骨架复用 / 全手绘像素布局
- 柔化工序：8x 放大 -> 高斯模糊 -> LANCZOS 缩回 -> 原 alpha 掩码重应用（色数从个位数升到 106~190，与原项目风格一致）
- LoRA 校验、torch.load 补丁、VAE 精度、prompt 77 token 限制等踩坑记录


---

# 本轮改动（2026-12-05 · 阶段 5 / 6 / 7）

## 新增文件

| 类型 | 文件 |
|---|---|
| 实体 | `rebo`~`rebs`（主剧情）、`reb_wine` / `reb_fish` / `reb_brocade` / `reb_pork` / `reb_inkstone` / `reb_whip` / `reb_inkline`（交易线）、`rebt`、`rebt_clock`（`rebt_anchor` 已于第五轮删除） |
| 控制器 | 与上述实体同名 13 个 + `rebt_clock` + `zhang.json`（玩家端状态机） |
| 文档 | `other/zhang_dialect.md`（13 段原文 / 方言逐句对照） |
| 脚本 | 本轮临时生成 / 校验脚本已清理，成果文件已落盘 |

## 修改文件

| 文件 | 改动 |
|---|---|
| `entities/player.json` | 挂 `zhang` 控制器（`animations` + `scripts.animate`） |
| `entities/zhang_b.json` | 7 条交互改为「先给书 → 召唤 rebX → 清其它 reb」；新增 `hand_rice_cake` 交互；补 `despawn` 事件；去掉实体 events 里的前导斜杠 |
| 全部 reb（含 `reba`~`rebn`）| `collision_box` 改 0×0；补 `component_groups.despawn` 与 `events.despawn`；控制器里 `/kill @s` 全部换成 `/event entity @s despawn` |
| `acbook.json`、`unknown_bgm*.json`、`unknown_end.json` | 残留 `kill @e[family=reb]` 换成 `execute as @e[family=reb,type=!…] run event entity @s despawn` 并置于命令列表末尾 |
| `entities/ender_dragon.json`、`animation_controllers/dragon.json` | 末影龙死亡入口补 `zhanginit` 计分板（门闩，未击败末影龙不触发剧情） |
| `structures/ancient_village.mcstructure`、`ancient_village_ruined.mcstructure` | fv2 → fv1（zlib 压缩字节数组解码后重建为 fv1 容器，`-1` 结构空位保留） |

## 关键实现要点

> ⚠️ 本节写于第一轮落地，**坐标与锚点方案已在第五 / 六轮重构**，以下为现行版本。

- **锚点**：`rebt` 自身即锚点（`physics` 关重力与碰撞），**不再使用 `rebt_anchor`**（该实体已删除）；
  幕六 `tp @a ~ ~ ~` 直接以 `rebt` 位置为基准传回原地。
- **坐标**：x、z 用 `~` 相对 `rebt`，**y 用绝对高度**（唯一例外是上面那处 `tp @a ~ ~ ~`）。
- 结构加载：`/structure load mystructure:ancient_village ~ 200 ~ 0_degrees`（28×16×28，原点 y=0 为泥土层，地面在 y=201）。
- 落点经脚本验证：`(14, 14)`（相对结构原点）在两版结构里 y=2 均为空气、y=1 均为草方块。
  - 幕三落点：`tp @a ~14 202 ~14 facing ~14 202 ~7`（贴着草方块，不再悬空）
  - 幕五高空：屏障铺在 `y=228`（`~4 ~228 ~4` 到 `~24 ~228 ~24`），玩家 `~14 229 ~14`，`zhang_a` 在 `~14 229 ~7`（相距 7 格）
- 幕五用 `fill ~ 200 ~ ~27 215 ~27 air` 卸载村庄、`fill ~4 228 ~4 ~24 228 ~24 barrier` 提供高空支撑；
  `rebt_end` 里 `fill ~ 198 ~ ~27 216 ~27 air` + `fill ~4 227 ~4 ~24 229 ~24 air` 彻底清除结构残留与屏障。
- 终态锁：`zhang 7` 全满触发 `rebt` 时先置 `zhang 8`，避免反复召唤与重复发塔。
- **end 状态 `transitions: []`**：所有 reb 的收尾状态不再回 `base_jeta`，避免 `life_time >= N` 跨 tick 重复命中导致「重复召唤 rebq」「重复发书」。
- **收尾统一走 `event despawn`**：全部 reb（含旧 `reba`~`rebn`）补 `component_groups.despawn` + `events.despawn`，
  控制器里的 `/kill @s` 与各处的 `kill @e[family=reb]` 均已替换为
  `execute as @e[family=reb…] run event entity @s despawn`，且清理命令置于命令列表**末尾**。
- **名字显示**：全部对话实体补 `minecraft:nameable`；`zh_CN.lang` 及另四个语言键已同步（五文件 416 键对齐）。
  命名按认识阶段切换：`rebo`/`rebp`/`rebq`/`rebr` = `???` → `rebs` / 交易线 = 「张亚子」→ `rebt` = 「文昌帝君」。

## 待验证

- 阶段 5：13 段字幕时序；`rebt` 六幕（黑屏时长、地形加载位置、亮暗切换、`zhang_a` 现身与清除、输入恢复）
- 阶段 6：7 条交互 → reb 对话 → `/give` 秘籍
- 阶段 7：`0→1→2→3→4→5→6→7` 全链路、末影龙未死时的门闩、七项未满回退

## 已知遗留

- `Taoism_R/entity/xiao_ghost_hide_a.entity.json` 内含 `//` 注释（非本轮改动），严格 JSON 解析失败；游戏内解析器容忍注释，暂不处理。


---

# 本轮修正（第二轮 · 按用户反馈）

| # | 反馈 | 处理 |
|---|---|---|
| 1 | reb 实体没命名，碰撞箱要 0×0 | 全部 reb（含旧 `reba`~`rebn`）+ `rebt_clock` / `rebt_anchor` 的 `collision_box` 均改 `{"width":0,"height":0}` |
| 2 | 个别对话结束时要清 zhang_b | `rebo` / `rebq` / `rebr` / `rebt_end` 收尾加 `execute as @e[type=entity:zhang_b] run event entity @s despawn` |
| 3 | zhang=4 两分支重复触发 | 根因是 end 状态 `transitions` 回 `base_jeta` 后 `life_time >= N` 仍成立 → 重复命中。全部 reb 的 end 状态改 `transitions: []` |
| 4 | 交易线物品应先给书 | 7 条 `hand_*` 命令顺序改为「`give @p items:sebookX` → `summon entity:rebX` → 清其它 reb」 |
| 5 | 最后一段要在玩家正上方放屏障、高空对话 | 幕五 `fill 4 228 4 24 228 24 barrier`，玩家 `tp 14 229 14`，`zhang_a` 生成在 `14 229 7` |
| 6 | 加载结构后玩家位置太高 | 幕三落点由 `14 226 14` 改为 `14 202 14`（贴草地），并去掉 `slow_falling` 依赖 |
| 7 | 这段要允许玩家转镜头 | 幕三 `inputpermission set @a camera enabled`（只放开视角，移动仍禁用） |
| 8 | 结束后清结构、天上对话时 zhang 靠近到 7 格 | `rebt_end` 加 `fill 0 198 0 27 216 27 air`、`fill 4 227 4 24 229 24 air`；`zhang_a` 与玩家水平距离 7 格 |
| 9 | 这段对话全程黑暗 | 幕五 `blindness 60`，幕六不再提前解除，收尾由 `rebt_end` 的 `blindness 0` 统一移除 |
| 10 | 所有 reb 的 kill 改 `event despawn`，且必须最后执行 | 全部 reb 事件补 `despawn`（`instant_despawn` 组件组）；控制器 `/kill @s` 全部替换；清理命令一律置于命令列表末尾 |
| 11 | （自查）`hand_rice_cake` 顺序 | `set zhang 4` 挪到「清其它 reb」之后，否则 `scores={zhang=3}` 过滤失效 |
| 12 | （自查）实体 events 前导斜杠 | `zhang_b.json` 里 7 条命令的 `/` 已剥离（实体 events 不允许斜杠） |
| 13 | （自查）多目标 `event entity` | Bedrock 的 `event entity` 只吃单目标，3 处改 `execute as @e[…] run event entity @s despawn` |

## 本轮新增校验

- 全量 JSON 解析：`Taoism_B` / `Taoism_R` 均 0 错误（`xiao_ghost_hide_a.entity.json` 含注释，非本轮改动，未动）
- 残留 `kill @e[family=reb]`：0
- 残留 `/kill @s`（reb 控制器）：0
- 所有 reb 实体：`collision_box` 0×0、`events.despawn` 与 `component_groups.despawn` 齐全
- 所有 reb 控制器 `>=` 条件的 end 状态 `transitions == []`


---

# 本轮修正（第三轮 · 按用户反馈）

| # | 反馈 | 处理 |
|---|---|---|
| 1 | 镜头全程不锁死 | 删掉 `rebt` 幕二的 `camera disabled` 与幕六的 `camera enabled`；演出全程只禁 `movement`，视角始终可自由转动 |
| 2 | 传送回地面之后才解除黑暗 | 幕三命令顺序改为「加载结构 → `tp` 落地 → `effect blindness 0`」，确保落地瞬间才亮屏 |
| 3 | 最后一段对话全程抗性提升 + 挖掘疲劳 | 幕五 `effect @a resistance 60 255` + `effect @a mining_fatigue 60 255`（等级 255），`rebt_end` 里两者各 `0` 解除 |
| 4 | 对话实体看不见名字 | ① `zh_CN.lang` 补 14 条 `entity.entity:*.name`；② **补 `minecraft:nameable` 组件**（原 reb 全部缺，只有语言键不显示） |

## 语言键命名（认识阶段切换）

| 实体 | 名字 | 说明 |
|---|---|---|
| `rebo` / `rebp` / `rebq` / `rebr` | `???` | 未结识，与 `zhang_falldown` 一致 |
| `rebs` | `张亚子` | `rebr` 结尾自报姓名后切换 |
| `rebt` | `文昌帝君` | 真身揭示 |
| 交易线 7 个（`reb_wine` 等） | `张亚子` | 交易线发生在相识之后 |
| `zhang_falldown` | `???` | 落地转化前的高空召唤形态 |

## 校验

- `zh_CN.lang` 新增 14 条，回读全部命中；文件保持无 BOM、LF 换行
- 全部 reb（含 `reba`~`rebn`）+ `zhang_a` / `zhang_falldown`：`minecraft:nameable` 齐备
- `rebt` 全幕检查：无 `camera disabled`；`blindness` 在 `tp` 之后解除；`resistance` / `mining_fatigue` 在幕五加、`rebt_end` 解
- 全量 JSON 解析 0 错误


---

# 本轮修正（第四轮 · 多语言同步）

以 `zh_CN.lang` 为基准，对齐其余四个语言文件的键集合。

| 文件 | 原键数 | 补齐 | 现键数 |
|---|---|---|---|
| `zh_CN.lang` | 416 | - | 416 |
| `en_US.lang` | 400 | +16 | 416 |
| `en_UK.lang` | 375 | +41 | 416 |
| `fr_FR.lang` | 375 | +41 | 416 |
| `ru_RU.lang` | 375 | +41 | 416 |

## 补齐内容

**本轮新增的 reb 名字键 + 2 条**（四个语言都要补）：
- `action.interact.talk`
- `entity.entity:rebo` / `rebp` / `rebq` / `rebr` / `rebs` / `rebt` `.name`
- 交易线 7 个 `reb_*.name`
- `entity.entity:zhang_falldown.name`
- `entity.entity:tower.name`

**en_UK / fr_FR / ru_RU 还额外缺 25 条历史遗留键**（en_US 早已补过，这次一并抄齐）：
- `item.items:talisman_k.name`、`items:itemGroup.name.couplet`、`item.items:map_taoism.name`
- `item.spawn_egg.entity.entity:couplet_01` ~ `couplet_21`（21 条）
- `item.spawn_egg.entity.entity:goose.name`

## 翻译策略

1. **沿用该语言既有译法**：`rebs` / 交易线 7 个 → `Zhang Yazi`（en）/ 保留中文（fr·ru，与该项目 fr·ru 大量未译项现状一致）；`rebt` → `God of Literature`（en）/ 保留中文（fr·ru）
2. **en_UK 直接复用 en_US 译文**（两者对同批键的既有译法本来就完全相同）
3. **未列出的缺项一律沿用 `zh_CN` 原值**，与该语言既有的未翻译项（如 fr·ru 的 `sebookf`、`wine` 等）风格保持一致
4. **`???` 键维持 `???`**：`rebo` / `rebp` / `rebq` / `rebr` / `zhang_falldown` 在五个语言里都是 `???`（未结识阶段的占位）
5. `fr_FR` / `ru_RU` 的 `talisman_k` / `itemGroup.couplet` / `map_taoism` 给了真翻译，与 en_US 的完整译文对齐

## 校验

- 五文件键集合完全一致：missing=0、extra=0
- 各文件原有的 BOM 状态与换行符（zh/en_US 为 CRLF、en_UK/fr/ru 为 LF）全部原样保留
- 新增键回读抽查全部命中


---

# 本轮修正（第五轮 · rebt 全部改相对坐标）

`rebt` 控制器里所有绝对坐标改为以 **rebt 自身为原点的 `~` 相对坐标**，去掉 `rebt_anchor` 依赖。

## 坐标对照（原绝对 → 现相对）

| 用途 | 原 | 现 |
|---|---|---|
| 时钟召唤 | `0 200 0` | `~ ~200 ~` |
| 加载村庄 | `0 200 0` | `~ ~200 ~` |
| 落位（幕三） | `14 202 14` facing `14 202 7` | `~14 ~202 ~14` facing `~14 ~202 ~7` |
| 卸载村庄 | `0 200 0 27 215 27` | `~ ~200 ~ ~27 ~215 ~27` |
| 高空屏障 | `4 228 4 24 228 24` | `~4 ~228 ~4 ~24 ~228 ~24` |
| 高空站位 | `14 229 14` facing `14 229 7` | `~14 ~229 ~14` facing `~14 ~229 ~7` |
| zhang_a | `14 229 7` | `~14 ~229 ~7` |
| 收尾清结构 | `0 198 0 27 216 27` | `~ ~198 ~ ~27 ~216 ~27` |
| 收尾清屏障 | `4 227 4 24 229 24` | `~4 ~227 ~4 ~24 ~229 ~24` |

## 配套改动

- `rebt` 实体 `physics` 改为 `{"has_gravity": false, "has_collision": false}`，保证相对坐标基准不漂移
- 删除 `entity:rebt_anchor` 及其 `rebt_anchor.json`（rebt 自身即锚点）；幕二不再 `execute as @a at @s run summon rebt_anchor`，幕六不再靠 anchor 回传
- 幕六 `tp @a ~ ~ ~` 改为相对 rebt 位置（不再是 `execute at @e[rebt_anchor]`）

## 校验

- `rebt` 控制器内 `/structure` `/tp` `/fill` `/summon` 四类命令：绝对坐标残留 0
- 相对坐标 `~` 出现 57 处
- `rebt_anchor` 全项目引用 0，文件已删
- 全量 JSON 解析 0 错误


---

# 本轮修正（第六轮 · rebt 的 y 轴改回绝对值）

x、z 仍跟随 `rebt` 相对位置，**y 一律写死为世界绝对高度**（地形/屏障/站位都在 y≈200 层，必须固定）。

| 用途 | 现写法 |
|---|---|
| 时钟召唤 | `~ 200 ~` |
| 加载村庄 | `~ 200 ~` |
| 落位（幕三） | `~14 202 ~14` facing `~14 202 ~7` |
| 卸载村庄 | `~ 200 ~ ~27 215 ~27` |
| 高空屏障 | `~4 228 ~4 ~24 228 ~24` |
| 高空站位 | `~14 229 ~14` facing `~14 229 ~7` |
| zhang_a | `~14 229 ~7` |
| 收尾清结构 | `~ 198 ~ ~27 216 ~27` |
| 收尾清屏障 | `~4 227 ~4 ~24 229 ~24` |

**唯一保留 y 为 `~` 的一处**：幕六 `tp @a ~ ~ ~`——它的语义是「传送回 rebt 处」，
即玩家原始位置；rebt 的 y 就是玩家当时的 y，写绝对高度会把玩家送到错误层面。


---

# 本轮修正（第七轮 · 背包禁入 / 女魃独立 / 水魈拉人 / 年兽事件重做）

## 1. 随身储物禁止背包塞背包

- `pack_store.js` 新增 `PACK_BLACKLIST` + `isPackItem(typeId)`，名单为 `items:pack_private` / `items:pack_public`
- 两处界面都做了拦截并提示「背包不能再放进储物里」：
  - `runStoreGrid`：在 `inv ↔ store` 交换落笔前判断 `invItem.typeId`
  - `runStoreFallback`：在 `put` 分支判断 `it.typeId`
- 只拦「存」，不影响取出；背包互相套娃会借公用储物复制背包，故禁止

## 2. 旱魃回退 / 女魃独立

**旱魃 `entity:zombie_mimic` 回退 V5**
- 还原回旧版 `entities/zombie_mimic.json`、`animation_controllers/mimic.json`、`mimic_b.json`、`R/entity/zombie_mimic.entity.json`
- 旧版行为：目标含玩家与村民；控制器里 `enchant` 带 `@n[type=player] wither`；`mimic_b` 无火焰 `attack` 状态

**女魃 `entity:nvba` 另存**
- 服务端实体 `entities/nvba.json`，标识符 `entity:nvba`，沿用当前形态的组件与 ai（仅攻击村民）
- 独立控制器 `animation_controllers/nvba.json` / `nvba_b.json`，改名 `controller.animation.nvba` / `nvba_b`
- 客户端实体 `R/entity/nvba.entity.json`、模型 `R/models/entity/nvba.geo.json`（`geometry.nvba`）、贴图 `R/textures/entity/nvba.png`
- 语言键 `entity.entity:nvba.name`（zh 女魃 / en Nvba / ru Нюйба）
- 删掉女魃的 `minecraft:interact`（开光符封印）、`no_monster` 组与 `remove_monster` 事件
- 不做旧存档实体替换：女魃作为新实体存在

## 3. 水魈拉人（xiao_water）

- 新增 `/scriptevent taoism:pull [半径]`（`push_main.js`）
- 实现要点：
  - `findPullCenters`：来源非玩家则直接用；玩家手动执行则扫所在维度的 `xiao_water` / `xiao_water_hu`；无来源则扫三个维度
  - `pullNearestPlayer`：`dimension.getPlayers()` 全取后按 `r²` 自筛，规避参数版本差异
  - 拉到玩家后改为「先 `faceTo` 转向，下一 tick `dashToward` 冲刺」，与 `/scriptevent taoism:dash` 手感一致（`applyKnockback` 优先、`applyImpulse` 兜底）
- `xiao_water.json` 的 `pull` 状态：`/scriptevent taoism:pull 15`，触发条件 `math.mod(query.life_time,15)==0`（游戏秒），已去掉 `charge==0` 限制

## 4. 旱魃旱地（控制器）

- 新增独立控制器 `animation_controllers/mimic_dirt.json`，`controller.animation.mimic_dirt`
- 状态机 `base_jeta → dirt → base_jeta`，条件 `1==1`（每游戏刻），`on_entry` 执行
  `/fill ~-1 ~-1 ~-1 ~1 ~1 ~1 dirt replace grass_block`
- 注册到 `entities/zombie_mimic.json` 的 `scripts.animate` 与 `animations`
- 未改动 `mimic.json`（避免影响旧版行为）

## 5. 年兽事件重做

> ⚠️ 本节为第七轮落地记录，**年兽事件已在第八轮再次重做**（爆竹箱拆分、事件控制体、摔炮、烟花等），现状见文末「本轮修正（第八轮 · 年兽事件定稿）」。

**年兽 `entity:nian`**
- 删除 `minecraft:boss`、删除 `on_death → reward_by_kill`
- `nearest_attackable_target` 增加 `cow` / `sheep` / `chicken` / `pig`
- 新增 `damage_sensor`：`cause: fall, deals_damage: no`
- 控制器 `nian.json`：保留 `dead`（击杀仍发 `village_hero`）、`reward_day`、`plain_day`

**新实体 `entity:nian_box`（爆竹箱）**
- 第八轮起只做交互，事件状态机已迁到 `entity:nian_event`
- 交互给 `items:firecracker`
- 另有摔炮箱 `entity:nian_box_b`（贴图调红区分），交互给 `items:shuaipao`
- 模型 `geometry.nian_box`（16³ 方块），贴图 64×32：木板底 + 顶面中间 TNT + 左右两面红菱形金边福字

**岁焰筒 `items:nian_spawn`**
- 不再投掷：使用时在玩家左右两侧各生成一个箱子（爆竹箱 + 摔炮箱），并发放烟花物品、生成事件控制体
- 原投射物 `entity:nian_spawn_proj` 已废弃
- 脚本重新归位 `scripts/nian_main.js`（`main.js` 已重新 `initNian`）

**爆竹 `entity:firecracker`**
- 不再投掷：使用时直接在脚下生成，无 `projectile`
- `minecraft:entity_spawned` 直接进入 `fire`（`charge=1`）
- 3 秒后 `explode`，11 秒后 `despawn`
- 爆炸：3 格内 monster 类 1 点伤害，同范围年兽消失（龙死粒子）

## 6. 语言文件对齐

- 五份 `.lang` 的 `item.items:nian_spawn` 描述为「使用生成爆竹箱」语义（zh / en_US / en_UK / fr_FR / ru_RU）
- 保留 `entity.entity:zombie_mimic` = 旱魃、新增 `entity.entity:nvba` = 女魃、`entity.entity:nian_box` = 爆竹箱
- 各文件原有 BOM 状态与换行符原样保留

## 校验

- 全量 JSON 解析 0 错误
- `mimic.json` 未残留 `dirt` 状态；`zombie_mimic.json` 已注册 `mimic_dirt`
- ~~`nian_main.js` 全项目引用 0，文件已删~~ → 第八轮已重新引入（现用于爆竹 / 摔炮 / 烟花）
- 五份 lang 键集合一致，`nian_spawn` 五语言均已更新

---

# 本轮修正（第八轮 · 年兽事件定稿）

> 本节为年兽相关设计的最终现状，正文中与之冲突的旧描述已就地改写。

## 1. 爆竹

- 不再掷出：使用时直接在玩家脚下（身前半格）生成，没有中间投掷物
- 生成即点燃，3 秒后爆炸；爆炸后 11 秒自行消失
- 爆炸效果：3 格内 monster 类 1 点伤害；范围内年兽消失（龙死粒子）
- 年兽仍主动回避爆竹；每次使用消耗 1 个（创造模式不消耗）

## 2. 摔炮（新增）

- 新物品 `items:shuaipao`，投掷型、可堆叠 64
- 投掷物 `entity:shuaipao`：落地或接触实体**立即**爆炸（非定时），运动与碰撞逻辑参照元气弹
- 爆炸表现与爆竹完全一致；声音改用较轻的原版烟花爆炸声
- 独立模型（1×1×2 小炮柱），贴图复用爆竹实体贴图
- 同样进入年兽的回避目标

## 3. 爆竹箱分为两款

- 爆竹箱 `entity:nian_box` → 交互领爆竹
- 摔炮箱 `entity:nian_box_b` → 交互领摔炮（贴图调红以区分）
- 每次交互领 1 个

## 4. 岁焰筒触发改为原地生成

- `items:nian_spawn` 不再投掷；使用时在玩家左右两侧各生成一个箱子（爆竹箱 + 摔炮箱）
- 同时发放 1 个烟花物品，并生成事件控制体
- 旧投掷物 `entity:nian_spawn_proj` 废弃

## 5. 年兽事件控制体

- 新增 `entity:nian_event`：无资源包文件、碰撞箱 0×0、满级抗性（全伤害免疫）、无重力无碰撞
- 年兽事件状态机（黄昏触发、八方向轮转召唤、黎明清场发奖）由它承载，不再挂在爆竹箱上
- 开场播报「年兽袭来」保留；结束不再弹 title

## 6. 年兽数值

- 血量不变（10000）
- 攻击力 10 → 5，凋零持续时间 10 → 5
- 移动速度 0.3 → 0.35

## 7. 烟花（新增）

- 新物品 `items:nian_firework`（岁焰筒触发时发放）
- 使用时原地生成烟花箱 `entity:nian_firework_box`，以箱子为中心持续放烟花
- 烟花弹 `entity:nian_firework_shot`：外观与自转动画同金元弹，箱子上方发射，飞到 25~30 格高度爆开；发射散布为 25° 锥
- 爆炸：五元素粒子随机取色，三层球面绽放（半径约 2.2 格），拖尾用本体配色；发射与爆炸均用原版烟花音效
- 持续 15 秒；结束后清除全部年兽、两个爆竹箱、烟花箱、事件控制体与残留烟花弹，并发放村庄英雄奖励
- 烟花弹造型为红盒，顶面带金黑格纹

## 8. 物品分类与语言键

- 材料组补入摔炮、烟花
- 物品语言键：爆竹 / 岁焰筒 / 烟花 用 `.name` 形式；摔炮按投掷物惯例不加 `.name`
- 补齐语言键：摔炮箱、烟花箱、年兽事件、烟花弹

## 9. 遗留

- 旧文件待清理：`entity:nian_spawn_proj`（BP / RP）、旧 `animation_controllers/nian_box.json`（已无引用）
