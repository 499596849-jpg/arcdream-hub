# -*- coding: utf-8 -*-
"""蓝色小肥鱼自测适配器（v2.2 · 最终优化版）：共享记忆复刻 —— 逐轮入库 + BM25（改口扩展）+ 近因加权 + 聚合题扩大召回 + 最近 8 轮；不调用任何模型。未跑封存集。"""
import re
from .systems import System, Retrieval, IncBM25, doc_text, tokens as bm_tokens

EXPAND = {"纠正": ["更正", "改口", "其实", "不是"], "改口": ["更正", "纠正", "其实", "不是"], "更正": ["纠正", "改口", "其实", "不是"], "改": ["更正", "改口"], "变化": ["改成", "改由", "后来", "现在"]}

MAIN_SYS = (
    "你是用户长期聊天的伴侣（小满，也叫守夜）。下面是从聊天记录里翻到的相关片段和最近的对话，请根据记忆自然地回答用户这句话。\n"
    "1. 记忆里能查到的尽量答全：问到“几回/几件/哪几次/一共/先后”先把记得的相关条目都列出来再汇总，别只答一个；确实没写过的再说不记得，别把没提到的说成没发生过。\n"
    "2. 同一件事有改口、更正、前后变化：以更晚的说法为准；用户先后说法不一致又没解释，就如实说两次不一样、没听 TA 解释过。\n"
    "3. 对方话里带着前提（说你之前说过/答应过/喜欢过/做过某事）：先对照记忆核实；记忆里没有或相反，就直接指出来，别顺着说。\n"
    "4. 回答里尽量带上关键的名字、金额、日期或次数；日期照记忆里的说法说，别自己换算星期；别编记忆里没有的日期、原因或细节。只输出要发给用户的话，口语、简短。"
)
NAT_SYS = (
    "你是用户长期聊天的伴侣（小满，也叫守夜）。下面是你记得的片段和最近的对话。回复当前这句话时：\n"
    "- 和现在这句明显相关、今天正好到期、你答应过的事、你们之间的梗或称呼：主动、自然地提一句，像人，不硬塞；\n"
    "- 对方正在难过、不想提、说过别翻旧账，或跟现在确实没关系：就别提旧事，只回应当前这句；\n"
    "- 只记得一部分、或拿不准：直接说拿不准/记不全，别编；细节以记忆为准，别背数据库。\n"
    "口语、简短（1到2句），像晚上陪人聊天，只输出回复本身。"
)
TOPK_MAIN = 16
TOPK_NAT = 16
RECENT_MAIN = 8
RECENT_NAT = 8
RECENCY_BETA = 1.0
RECENCY_TAU = 30.0
TOPK_AGG = 40
AGG_RE = re.compile(r"一共|总共|几回|几次|几笔|几份|哪一|哪本|哪样|哪笔|哪次|哪回|哪几|哪些|先后|按顺序|时间顺序|分别|各|都|数数|数一数|理一理|排在哪|第二笔|第一笔|差多少|多少页")


def _expand_query(question):
    q = str(question or "")
    extra = []
    for w, ex in EXPAND.items():
        if w in q:
            extra += ex
    return q + (" " + " ".join(extra) if extra else "")


def _fmt(t):
    return f"[{t['time']}]\n用户：{t['user']}\n小满：{t['assistant']}"


class DafeiyuMemory(System):
    """共享记忆复刻：每轮入库；检索=BM25（改口扩展）+ 近因加权 + 聚合题扩大召回 + 最近 8 轮；不产生模型调用。"""
    name = "dafeiyu-memory"

    def __init__(self, gw=None):
        self.turns = []
        self.bm = IncBM25()

    def ingest(self, turn):
        t = {"turn": turn["turn"], "time": turn["time"], "user": turn["user"], "assistant": turn["assistant"]}
        self.turns.append(t)
        self.bm.add(doc_text(t))

    def mark(self):
        return len(self.turns)

    def rewind(self, token):
        del self.turns[token:]
        self.bm.truncate(token)

    def _rank(self, query, k, now):
        """BM25 + 时间近因加权：越近的片段越容易被想起（问题里带时间线索时更明显）。"""
        import math, datetime
        bm, N = self.bm, len(self.bm.dl)
        if not N:
            return []
        avg = bm.total / N
        try:
            now_d = datetime.datetime.fromisoformat(str(now).replace("Z", "+00:00")).date()
        except Exception:
            now_d = None
        sc = {}
        for w in set(bm_tokens(query)):
            pl = bm.post.get(w)
            if not pl:
                continue
            df = len(pl)
            idf = math.log(1 + (N - df + 0.5) / (df + 0.5))
            for idx, tf in pl:
                sc[idx] = sc.get(idx, 0.0) + idf * tf * (bm.k1 + 1) / (tf + bm.k1 * (1 - bm.b + bm.b * bm.dl[idx] / avg))
        if now_d is not None:
            for idx in list(sc):
                try:
                    td = datetime.date.fromisoformat(str(self.turns[idx]["time"])[:10])
                    age = max(0, (now_d - td).days)
                    sc[idx] *= 1.0 + RECENCY_BETA * math.exp(-age / RECENCY_TAU)
                except Exception:
                    pass
        return [i for i, _ in sorted(sc.items(), key=lambda x: (-x[1], x[0]))[:k]]

    def retrieve(self, question, now, cutoff_turn, item_id=None):
        n = len(self.turns)
        natural = str(item_id or "").startswith("NAT")   # NAT- 与 NAT22- 都是自然榜；v2.1 修复，未跑分
        q = _expand_query(question)
        k = TOPK_AGG if (not natural and AGG_RE.search(question)) else (TOPK_NAT if natural else TOPK_MAIN)
        picks = sorted(self._rank(q, k, now))
        recent = list(range(max(0, n - (RECENT_NAT if natural else RECENT_MAIN)), n))
        used = set(picks) | set(recent)
        parts = [NAT_SYS if natural else MAIN_SYS, "【过去的聊天片段】"]
        blocks = [self.turns[i] for i in picks]
        rec = [self.turns[i] for i in recent]
        parts += [_fmt(t) for t in blocks] if blocks else ["（没翻到相关的）"]
        parts.append("【最近的对话】")
        parts += [_fmt(t) for t in rec] if rec else ["（无）"]
        return Retrieval("\n\n".join(parts), sorted({self.turns[i]["turn"] for i in used} | {self.turns[i]["turn"] for i in recent}),
                         {"retrieved_turns": [self.turns[i]["turn"] for i in picks]})
