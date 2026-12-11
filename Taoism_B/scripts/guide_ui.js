// 道术档案 · 条目查询界面
// 由 scripts/main.js 在收到 /scriptevent guide:open 时调用
//
// 2.x 适配说明（@minecraft/server-ui 2.4.0）：
//   ActionFormData / ModalFormData 的按钮与控件用法与 1.x 一致；
//   ModalFormData.dropdown/slider/textField/toggle 移除了 defaultValue 参数，
//   本文件原本就没用默认值，无需改。
//   本文件只用 ActionForm、ModalForm，不涉及 CustomForm。
import { system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { ENTRIES } from "./guide_data.js";

// 每页条目数
const PAGE_SIZE = 20;
// 详情页内联展示的下一级条目上限，超出转入独立列表
const CHILD_INLINE = 8;
// 描述每页字符数（表单 body 过长会显示异常，分页规避）
const DESC_LIMIT = 600;

// ------------------------------------------------------------ 索引

const BY_ID = {};
for (let i = 0; i < ENTRIES.length; i++) {
  BY_ID[ENTRIES[i].i] = ENTRIES[i];
}

const CHILDREN = {};
for (let i = 0; i < ENTRIES.length; i++) {
  const e = ENTRIES[i];
  if (e.p === null || e.p === undefined) continue;
  if (!CHILDREN[e.p]) CHILDREN[e.p] = [];
  CHILDREN[e.p].push(e);
}
for (const key in CHILDREN) {
  CHILDREN[key].sort(function (a, b) { return a.i - b.i; });
}

function childrenOf(id) {
  return CHILDREN[id] || [];
}

function labelOf(e) {
  return e.t;
}

function iconOf(e) {
  return e.img ? e.img : undefined;
}

// 把描述按行切分成若干页，单行超长时硬切
function splitDesc(text) {
  if (!text || text.length === 0) return [""];
  const lines = text.split("\n");
  const pages = [];
  let cur = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > DESC_LIMIT) {
      if (cur.length > 0) { pages.push(cur); cur = ""; }
      let rest = line;
      while (rest.length > DESC_LIMIT) {
        pages.push(rest.slice(0, DESC_LIMIT));
        rest = rest.slice(DESC_LIMIT);
      }
      cur = rest;
      continue;
    }
    if (cur.length > 0 && cur.length + 1 + line.length > DESC_LIMIT) {
      pages.push(cur);
      cur = line;
      continue;
    }
    cur = cur.length > 0 ? cur + "\n" + line : line;
  }
  if (cur.length > 0 || pages.length === 0) pages.push(cur);
  return pages;
}

// ------------------------------------------------------------ 表单工具

function wait(ticks) {
  return new Promise(function (resolve) {
    system.runTimeout(resolve, ticks);
  });
}

// 玩家可能正开着聊天框，UserBusy 时重试
async function open(player, form) {
  for (let attempt = 0; attempt < 10; attempt++) {
    let res;
    try {
      res = await form.show(player);
    } catch (err) {
      return undefined;
    }
    if (!res) return undefined;
    if (!res.canceled) return res;
    if (res.cancelationReason === "UserBusy") {
      await wait(1);
      continue;
    }
    return undefined;
  }
  return undefined;
}

// actions: [{label, icon, run}] —— run 内部自行继续导航
async function renderForm(player, title, body, actions) {
  const form = new ActionFormData().title(title).body(body);
  for (let i = 0; i < actions.length; i++) {
    form.button(actions[i].label, actions[i].icon);
  }
  const res = await open(player, form);
  if (!res) return;
  const act = actions[res.selection];
  if (!act || typeof act.run !== "function") return;
  await act.run();
}

// ------------------------------------------------------------ 主菜单

export async function showMain(player) {
  const body =
    "共收录 " + ENTRIES.length + " 条条目。\n" +
    "可输入关键词检索，也可直接浏览全部条目。\n" +
    "每条条目可查看上一级条目、下一级条目，并跳转继续查询。";

  await renderForm(player, "道术档案", body, [
    { label: "关键词检索", run: function () { return showSearch(player); } },
    { label: "条目列表", run: function () { return showList(player, 0); } },
    { label: "关闭" },
  ]);
}

// ------------------------------------------------------------ 检索
// 规则：先匹配键名（标题），全部键名匹配结束后再匹配描述内容

function searchEntries(key) {
  const lower = key.toLowerCase();
  const hits = [];
  const used = {};

  // 第一轮：标题
  for (let i = 0; i < ENTRIES.length; i++) {
    const e = ENTRIES[i];
    if (e.t.toLowerCase().indexOf(lower) >= 0) {
      hits.push(e);
      used[e.i] = true;
    }
  }

  // 第二轮：描述正文（跳过已命中的）
  for (let i = 0; i < ENTRIES.length; i++) {
    const e = ENTRIES[i];
    if (used[e.i]) continue;
    if (e.d && e.d.toLowerCase().indexOf(lower) >= 0) {
      hits.push(e);
    }
  }

  return hits;
}

async function showSearch(player) {
  const form = new ModalFormData()
    .title("关键词检索")
    .textField("关键词（优先匹配键名，再匹配内容）", "例如：符箓 / 剑 / 桃木");

  const res = await open(player, form);
  if (!res) return;

  let key = "";
  if (res.formValues && res.formValues.length > 0) {
    const v = res.formValues[0];
    key = v === undefined || v === null ? "" : String(v).trim();
  }
  if (!key) {
    await showMain(player);
    return;
  }

  const hits = searchEntries(key);
  if (hits.length === 0) {
    await renderForm(player, "检索结果", "没有匹配「" + key + "」的条目。", [
      { label: "重新检索", run: function () { return showSearch(player); } },
      { label: "返回主菜单", run: function () { return showMain(player); } },
    ]);
    return;
  }

  await showSearchResult(player, key, hits, 0);
}

async function showSearchResult(player, key, hits, page) {
  const pages = Math.max(1, Math.ceil(hits.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const start = p * PAGE_SIZE;
  const slice = hits.slice(start, start + PAGE_SIZE);

  const title = "检索「" + key + "」 " + (p + 1) + "/" + pages;
  const body = "命中 " + hits.length + " 条条目，当前第 " +
    (start + 1) + "–" + (start + slice.length) + " 条";

  const actions = [];
  for (let i = 0; i < slice.length; i++) {
    (function (e) {
      actions.push({
        label: labelOf(e),
        icon: iconOf(e),
        run: function () {
          return showEntry(player, e.i, function () {
            return showSearchResult(player, key, hits, p);
          }, 0);
        },
      });
    })(slice[i]);
  }
  if (p > 0) {
    actions.push({
      label: "上一页",
      run: function () { return showSearchResult(player, key, hits, p - 1); },
    });
  }
  if (p < pages - 1) {
    actions.push({
      label: "下一页",
      run: function () { return showSearchResult(player, key, hits, p + 1); },
    });
  }
  actions.push({ label: "重新检索", run: function () { return showSearch(player); } });
  actions.push({ label: "返回主菜单", run: function () { return showMain(player); } });

  await renderForm(player, title, body, actions);
}

// ------------------------------------------------------------ 全量列表

async function showList(player, page) {
  const total = ENTRIES.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const start = p * PAGE_SIZE;
  const slice = ENTRIES.slice(start, start + PAGE_SIZE);

  const title = "条目列表 " + (p + 1) + "/" + pages;
  const body = "共 " + total + " 条条目，当前第 " +
    (start + 1) + "–" + (start + slice.length) + " 条";

  const actions = [];
  for (let i = 0; i < slice.length; i++) {
    (function (e) {
      actions.push({
        label: labelOf(e),
        icon: iconOf(e),
        run: function () {
          return showEntry(player, e.i, function () {
            return showList(player, p);
          }, 0);
        },
      });
    })(slice[i]);
  }
  if (p > 0) {
    actions.push({ label: "上一页", run: function () { return showList(player, p - 1); } });
  }
  if (p < pages - 1) {
    actions.push({ label: "下一页", run: function () { return showList(player, p + 1); } });
  }
  actions.push({ label: "返回主菜单", run: function () { return showMain(player); } });

  await renderForm(player, title, body, actions);
}

// ------------------------------------------------------------ 条目详情

async function showEntry(player, id, back, descPage) {
  const e = BY_ID[id];
  if (!e) {
    await showMain(player);
    return;
  }

  const parent = e.p === null || e.p === undefined ? undefined : BY_ID[e.p];
  const kids = childrenOf(id);
  const inlineKids = kids.slice(0, CHILD_INLINE);
  const hasMoreKids = kids.length > CHILD_INLINE;

  const descPages = splitDesc(e.d);
  const dp = Math.min(Math.max(0, descPage || 0), descPages.length - 1);

  let body = "";
  body += "上一级条目：" + (parent ? labelOf(parent) : "无（顶层条目）") + "\n";
  if (kids.length > 0) {
    body += "下一级条目：" + kids.length + " 个\n";
  }
  body += "图片：" + (e.img ? "见下方【条目图片】按钮图标" : "无") + "\n";
  body += "描述 " + (dp + 1) + "/" + descPages.length + "\n";
  body += "────────────\n";
  body += descPages[dp] && descPages[dp].length > 0 ? descPages[dp] : "（本条条目暂无描述）";

  const title = e.t;
  const actions = [];

  if (e.img) {
    actions.push({
      label: "【条目图片】" + e.t,
      icon: e.img,
      run: function () { return showEntry(player, id, back, dp); },
    });
  }
  if (parent) {
    actions.push({
      label: "▲ 上一级条目 " + labelOf(parent),
      icon: iconOf(parent),
      run: function () {
        return showEntry(player, parent.i, function () {
          return showEntry(player, id, back, dp);
        }, 0);
      },
    });
  }
  for (let i = 0; i < inlineKids.length; i++) {
    (function (kid) {
      actions.push({
        label: "▼ 下一级条目 " + labelOf(kid),
        icon: iconOf(kid),
        run: function () {
          return showEntry(player, kid.i, function () {
            return showEntry(player, id, back, dp);
          }, 0);
        },
      });
    })(inlineKids[i]);
  }
  if (hasMoreKids) {
    actions.push({
      label: "▼ 更多下一级条目（共 " + kids.length + " 个）",
      run: function () {
        return showChildList(player, id, 0, function () {
          return showEntry(player, id, back, dp);
        });
      },
    });
  }
  if (descPages.length > 1) {
    if (dp > 0) {
      actions.push({
        label: "◀ 描述上一页",
        run: function () { return showEntry(player, id, back, dp - 1); },
      });
    }
    if (dp < descPages.length - 1) {
      actions.push({
        label: "描述下一页 ▶",
        run: function () { return showEntry(player, id, back, dp + 1); },
      });
    }
  }

  actions.push({
    label: "返回",
    run: function () {
      if (back) return back();
      return showMain(player);
    },
  });

  await renderForm(player, title, body, actions);
}

// ------------------------------------------------------------ 下一级条目列表

async function showChildList(player, id, page, back) {
  const e = BY_ID[id];
  if (!e) {
    await showMain(player);
    return;
  }
  const kids = childrenOf(id);
  const pages = Math.max(1, Math.ceil(kids.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const start = p * PAGE_SIZE;
  const slice = kids.slice(start, start + PAGE_SIZE);

  const title = "下一级条目 · " + e.t + " " + (p + 1) + "/" + pages;
  const body = "「" + e.t + "」共有 " + kids.length + " 个下一级条目";

  const actions = [];
  for (let i = 0; i < slice.length; i++) {
    (function (kid) {
      actions.push({
        label: labelOf(kid),
        icon: iconOf(kid),
        run: function () {
          return showEntry(player, kid.i, function () {
            return showChildList(player, id, p, back);
          }, 0);
        },
      });
    })(slice[i]);
  }
  if (p > 0) {
    actions.push({
      label: "上一页",
      run: function () { return showChildList(player, id, p - 1, back); },
    });
  }
  if (p < pages - 1) {
    actions.push({
      label: "下一页",
      run: function () { return showChildList(player, id, p + 1, back); },
    });
  }
  actions.push({
    label: "返回",
    run: function () {
      if (back) return back();
      return showMain(player);
    },
  });

  await renderForm(player, title, body, actions);
}

// ------------------------------------------------------------ 对外接口

export function openGuide(player) {
  const p = showMain(player);
  if (p && typeof p.catch === "function") {
    p.catch(function () {});
  }
}