# 可兑换物品表（兑换页展示）
#
# 来源：原 trading/economy_trades/rec_trades.json 的 gives 项
# 格式：<物品id> <点数>
# 说明：
#   - 前 24 项在原价格表 rec_list.md 里有对应分值，直接沿用
#   - 后 10 项（经验瓶、原木、鞍、各类刷怪蛋）价格表里没有，
#     按原交易表的绿宝石价 × 300 折算（1 绿宝石 = 300 分）
#   - 想调价直接改这里，然后重跑 python other/gen_rec_data.py
experience_bottle 300
oak_log 300
coal 20
iron_ingot 100
gold_ingot 200
lapis_lazuli 50
diamond 1000
netherite_ingot 5000
pig_spawn_egg 300
sheep_spawn_egg 300
chicken_spawn_egg 600
cow_spawn_egg 1200
horse_spawn_egg 1200
rabbit_spawn_egg 300
entity:goose_spawn_egg 300
lead 10
saddle 300
redstone 2
observer 20
piston 20
sticky_piston 20
repeater 10
comparator 10
hopper 10
dispenser 10
daylight_detector 10
wheat_seeds 1
carrot 5
sugar_cane 5
potato 5
beetroot_seeds 5
pumpkin_seeds 10
melon_seeds 10
bamboo 10