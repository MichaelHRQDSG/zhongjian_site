import { resolvePublicBaseUrl } from "@/lib/backend-env";

export type Article = {
  slug: string;
  title: string;
  excerpt: string;
  tags: string[];
  duration: string;
  cover: string;
  img: string;
  publishedAt: string;
  author: string;
  content: string[];
};

export const ARTICLES: Article[] = [
  {
    slug: 'night-emotions',
    title: '深夜独处时，那些悄悄浮出的情绪',
    excerpt: '当白天的忙碌停下来，被压下去的情绪会悄悄浮出水面。你不孤单——这是常见的心理反应……',
    tags: ['独处', '情绪觉察'],
    duration: '8 分钟阅读',
    cover: 'night',
    img: '/assets/article-night.jpg',
    publishedAt: '2026-03-12',
    author: 'EAP 心理服务团队',
    content: [
      '白天的节奏很快：会议、消息、任务一项接一项。很多情绪来不及被看见，就被「先忙完再说」暂时压下。等到夜深人静，手机安静下来，那些白天被压住的失落、委屈、焦虑或疲惫，往往会在这时浮出水面。',
      '这并不代表你「脆弱」或「想太多」。恰恰相反，这是神经系统在告诉你：白天的负荷已经够高了，现在终于有空间去感受。对许多职场人来说，深夜独处是一天中少有的「情绪回放时间」。',
      '你可以先做一件简单的事：给情绪一个名字。是紧张，还是委屈？是愤怒，还是无力？命名本身就能降低情绪的模糊感。不必立刻解决问题，也不必强迫自己「想开点」。',
      '如果情绪很强，可以试试「纸笔卸载」：花 10 分钟把脑子里反复转的内容写下来，写完后合上本子。这不是为了写出漂亮文字，而是把内耗从身体里搬到纸上。',
      '若连续多日深夜情绪强烈、影响睡眠，建议你不必硬扛。可以预约一次咨询——让专业陪伴帮你一起整理这些夜间浮现的感受。',
    ],
  },
  {
    slug: 'letter-to-anxious-self',
    title: '给正在焦虑的自己写一封信',
    excerpt: '如果可以给三个月前的自己写一封信，你会说什么？书写是一种被证明有效的情绪整理方式……',
    tags: ['自我关怀', '情绪疏导'],
    duration: '6 分钟阅读',
    cover: 'letter',
    img: '/assets/article-letter.jpg',
    publishedAt: '2026-03-05',
    author: 'EAP 心理服务团队',
    content: [
      '焦虑时，人往往把自己当成「需要立刻修好的故障」。写信则换了一种关系：你暂时站到旁边，用更温和的语气，对自己说话。',
      '你可以这样开始：「亲爱的自己，我知道你这几天过得很紧……」然后写下三件事：你正在担心什么、你已经尽力做了什么、你此刻最需要什么（休息、确认、边界，或一句「没关系」）。',
      '书写的价值不在于文笔，而在于把混乱的感受结构化。研究与临床经验都显示：表达性书写有助于降低情绪负荷，让人从「被焦虑淹没」转向「能看见焦虑」。',
      '写完后，不必急着行动。先读一遍，问问自己：如果这是朋友写给我的，我会怎么回应？通常你会发现，对自己比对别人苛刻得多。',
      '把这封信留着。过几周再打开，你会看见自己走过的路。若写信后仍感到持续不安，欢迎通过测评或咨询获得更系统的支持。',
    ],
  },
  {
    slug: 'return-to-work-guide',
    title: '节后返岗的心理调适指南',
    excerpt: '假期结束返回岗位，「开工综合症」很正常。用这 5 个方法平稳过渡……',
    tags: ['节后调适', '实用指南'],
    duration: '5 分钟阅读',
    cover: 'return',
    img: '/assets/article-return.jpg',
    publishedAt: '2026-02-18',
    author: 'EAP 心理服务团队',
    content: [
      '节后返岗时出现疲惫、注意力下降、提不起劲，并不少见。身体与作息刚从假期模式切换回来，大脑也需要缓冲期。把它理解为「适应过程」，比苛责自己「怎么还没状态」更有帮助。',
      '方法一：前三天降低期待。优先处理真正紧急的事项，把「完美启动」换成「平稳启动」。',
      '方法二：固定睡眠与起床时间。哪怕假期作息紊乱，也尽量用三天把睡眠窗口拉回工作日节奏。',
      '方法三：上班前预留 10 分钟过渡。通勤路上听一段轻音频、做几次深呼吸，给大脑一个「即将进入工作」的信号。',
      '方法四：第一周主动安排一次短休息。午休散步、拉伸，比连续硬撑更利于恢复专注。',
      '方法五：允许自己「慢一点进入状态」。若两周后仍明显低落、失眠或恐惧上班，建议寻求 EAP 咨询支持，及时梳理压力来源。',
    ],
  },
  {
    slug: 'meeting-anxiety',
    title: '开会前总是紧张？三个稳定情绪的小方法',
    excerpt: '发言前心跳加速、手心出汗，并不等于能力不够。用可控的小练习，帮神经系统先「落地」……',
    tags: ['职场压力', '焦虑缓解'],
    duration: '6 分钟阅读',
    cover: 'office',
    img: '/assets/hero-office.jpg',
    publishedAt: '2026-03-20',
    author: 'EAP 心理服务团队',
    content: [
      '开会紧张很常见：被注视、被评价、怕说错，都会激活身体的应激反应。先记住——紧张是保护机制，不是能力否定。',
      '方法一：延长呼气。吸气 4 秒，呼气 6–8 秒，重复 5 轮。呼气长于吸气，有助于激活副交感神经，让心跳慢慢回落。',
      '方法二：双脚落地。开会前感受脚掌与地面的接触，轻轻交替踩地。身体「有根」时，思绪往往更稳。',
      '方法三：准备一句开场。把第一句话写清楚并默念两遍，例如「我先同步三点进展」。明确的开场能减少大脑空白。',
      '若紧张严重到回避发言、影响睡眠，可在测评中看看压力水平，或预约咨询一起练习更适合你的应对方式。',
    ],
  },
  {
    slug: 'workplace-perfectionism',
    title: '完美主义在职场里如何伤人又伤己',
    excerpt: '高标准能推动交付，但过度完美常带来拖延、内耗与关系紧张。如何把标准用在刀刃上……',
    tags: ['完美主义', '自我要求'],
    duration: '7 分钟阅读',
    cover: 'letter',
    img: '/assets/article-letter.jpg',
    publishedAt: '2026-03-08',
    author: 'EAP 心理服务团队',
    content: [
      '职场完美主义常常伪装成「负责」「追求卓越」。它的好处是认真；代价则是：反复修改、难以交付、对他人也苛刻，最后把自己耗空。',
      '可以区分两种标准：「足够好」与「无可挑剔」。多数日常任务需要的是前者——按时、可协作、风险可控。把「无可挑剔」留给真正关键决策与安全的事项。',
      '试着给任务设「完成线」：时间盒（如 90 分钟必须交一版）、验收清单（满足 3 条即可提交）。完成线保护的是可持续的输出，而不是降低专业度。',
      '当你发现自己因怕不够好而迟迟不动手，先做「粗糙的第一版」。行动会降低焦虑；空想会放大焦虑。',
      '若完美主义已影响睡眠、合作或情绪，咨询可以帮助你看见标准背后的恐惧，并练习更有弹性的自我要求。',
    ],
  },
  {
    slug: 'saying-no-at-work',
    title: '当工作边界变得模糊：如何温和地说「不」',
    excerpt: '不敢拒绝常常源于怕被否定。练习有温度的边界，并不等于不负责……',
    tags: ['边界', '沟通'],
    duration: '7 分钟阅读',
    cover: 'office',
    img: '/assets/hero-office.jpg',
    publishedAt: '2026-02-28',
    author: 'EAP 心理服务团队',
    content: [
      '边界模糊时，人会长期处在「随时待命」的状态：消息秒回、额外任务来者不拒、私人时间被不断侵占。短期像高效，长期是透支。',
      '温和说「不」可以用三步：承认请求、说明限制、给出替代。例如：「我理解这个很急；我这周已排满关键交付，周五前可以先给你一版要点，完整方案下周三交。」',
      '关键是：拒绝的是「此刻无法承接的量」，不是拒绝人。把焦点放在资源与优先级上，比单纯道歉更能建立专业边界。',
      '也可以先对内设定「可承诺标准」：每天可深度工作几小时、夜间是否回复、周末是否处理非紧急事项。自己先清楚，对外部才说得清。',
      '若你长期无法拒绝、伴随强烈内疚或恐惧，这往往与早期关系经验有关。EAP 咨询可以陪你一起练习更安全的边界表达。',
    ],
  },
  {
    slug: 'after-criticism',
    title: '被批评后，如何不陷入自我攻击',
    excerpt: '反馈刺痛时，大脑容易把「这件事没做好」听成「我不行」。把评价放回事件本身……',
    tags: ['职场反馈', '自我价值'],
    duration: '6 分钟阅读',
    cover: 'night',
    img: '/assets/article-night.jpg',
    publishedAt: '2026-03-15',
    author: 'EAP 心理服务团队',
    content: [
      '被批评后的第一反应常常是羞耻或防御。这很正常。先给自己 10 分钟「降温」，不要立刻回信或在会上争辩。',
      '降温后，把反馈拆成三栏：事实（发生了什么）、解释（对方可能在担心什么）、行动（我可以改进什么）。这能避免把批评扩大成对整个人的否定。',
      '对自己说一句：「我可以有失误，不代表我没有价值。」自我价值与工作表现相关，但不能被单次反馈完全定义。',
      '若反馈确实不公，也可以在情绪平稳后澄清：描述事实、表达影响、提出协作方式。坚定不等于攻击。',
      '如果批评后反复反刍、失眠或回避工作，建议及时寻求咨询支持，别让一次反馈变成长期的自我攻击循环。',
    ],
  },
  {
    slug: 'colleague-conflict',
    title: '与同事产生摩擦时，先照顾好自己的情绪',
    excerpt: '冲突当下最容易被情绪带走。先稳住自己，再谈协作，往往更有效……',
    tags: ['人际关系', '情绪管理'],
    duration: '6 分钟阅读',
    cover: 'family',
    img: '/assets/hero-family.jpg',
    publishedAt: '2026-03-01',
    author: 'EAP 心理服务团队',
    content: [
      '同事摩擦常见于资源争夺、沟通误解、风格差异。冲突本身不一定是坏事，关键是如何处理。',
      '第一步：把身体从「战斗模式」拉回来。离开现场几分钟、喝水、慢呼气，比立刻反击更能保护关系与职业形象。',
      '第二步：区分「我的感受」与「对方的意图」。你感到被忽视，不等于对方一定在故意针对你。假设先保守一点，空间会更大。',
      '第三步：用「描述—感受—请求」表达。例如：「昨天方案没有同步到我（描述），我有点措手不及（感受），以后关键变更能否提前半小时告知（请求）。」',
      '若摩擦反复发生并影响你的睡眠与出勤意愿，可以预约咨询，梳理互动模式，学习更稳妥的职场沟通策略。',
    ],
  },
  {
    slug: 'after-work-shutdown',
    title: '下班后脑子停不下来？试试「关机仪式」',
    excerpt: '人离开工位了，思绪还在加班。用固定仪式帮大脑切换频道……',
    tags: ['工作恢复', '压力释放'],
    duration: '5 分钟阅读',
    cover: 'night',
    img: '/assets/article-night.jpg',
    publishedAt: '2026-02-22',
    author: 'EAP 心理服务团队',
    content: [
      '很多人体会过：人到家了，脑子还在开会、回消息、预演明天。长期如此，恢复系统会受损，焦虑与失眠更容易出现。',
      '「关机仪式」不需要复杂，关键是固定、可重复。例如：写下明天三件最重要的事 → 合上电脑 → 清理桌面 → 听一首固定的歌离开工位。',
      '仪式在告诉大脑：「工作通道关闭，生活通道打开。」重复几天后，切换会越来越自动。',
      '回家后尽量安排与屏幕无关的过渡：洗澡、散步、做饭、跟家人闲聊。把「刷手机」放在过渡之后，减少信息继续刺激。',
      '若关机困难且伴随持续 rumination（反复想），可结合呼吸练习或预约咨询，排查是否存在过高的绩效焦虑或边界缺失。',
    ],
  },
  {
    slug: 'manager-as-container',
    title: '管理者的情绪容器：如何在高压下稳住团队',
    excerpt: '团队情绪常先落在管理者身上。先照顾好自己的容器，才能稳得住他人……',
    tags: ['管理者', '领导力'],
    duration: '8 分钟阅读',
    cover: 'office',
    img: '/assets/hero-office.jpg',
    publishedAt: '2026-03-18',
    author: 'EAP 心理服务团队',
    content: [
      '中层与基层管理者常处在「上传下达」的夹心位置：既要达成目标，又要承接团队焦虑。如果只输出要求、不处理情绪，团队协作很快会变脆。',
      '情绪容器不是压抑冲突，而是：允许情绪被看见，同时不让情绪主导决策。你可以先听 2 分钟，再谈方案；先确认压力，再拆任务。',
      '也请记得容器有容量。管理者同样需要出口：同伴交流、运动、咨询，或向上级明确资源缺口。透支式共情最终会变成情绪爆发。',
      '实用做法：例会留 5 分钟「障碍同步」（只说阻碍不甩锅）；一对一时先问「你最近状态怎样」再问进度；关键节点提前说明「什么是足够好」。',
      'EAP 也可为管理者提供专题支持：压力管理、反馈沟通、团队氛围建设。稳住自己，常常是稳住团队的第一步。',
    ],
  },
];

export const HOME_ARTICLE_LIMIT = 3;

export function getHomeArticles() {
  return ARTICLES.slice(0, HOME_ARTICLE_LIMIT);
}

export function getArticleBySlug(slug: string) {
  return ARTICLES.find((article) => article.slug === slug);
}

export function getAllArticleSlugs() {
  return ARTICLES.map((article) => article.slug);
}

export function articlesFromApi(list: unknown): Article[] | null {
  if (!Array.isArray(list)) return null;
  return list.map((item) => {
    const source = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const body = String(source.body || "").trim();
    const paragraphs = body.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
    const imageUrl = String(source.imageUrl || "").trim();
    const publicBase = resolvePublicBaseUrl().replace(/\/$/, "");
    let img = "/assets/article-night.jpg";
    if (imageUrl) {
      if (imageUrl.startsWith("data:")) {
        img = imageUrl;
      } else if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(imageUrl)) {
        const path = imageUrl.replace(/^https?:\/\/[^/]+/i, "") || "/";
        img = publicBase ? `${publicBase}${path}` : path;
      } else if (/^https?:/i.test(imageUrl)) {
        img = imageUrl;
      } else if (imageUrl.startsWith("/static/")) {
        img = publicBase ? `${publicBase}${imageUrl}` : imageUrl;
      } else {
        img = imageUrl.startsWith("/") ? imageUrl : `/${imageUrl}`;
      }
    }
    const tags = Array.isArray(source.tags)
      ? source.tags.map((tag) => String(tag || "").trim()).filter(Boolean)
      : [];
    return {
      slug: String(source.id || source.slug || ""),
      title: String(source.title || "").trim(),
      excerpt: String(source.excerpt || paragraphs[0] || "").trim(),
      tags,
      duration: String(source.duration || "").trim(),
      cover: "",
      img: img,
      publishedAt: String(source.publishedAt || ""),
      author: String(source.author || "EAP 心理服务团队"),
      content: paragraphs.length ? paragraphs : (body ? [body] : []),
    };
  }).filter((article) => article.slug && article.title);
}
