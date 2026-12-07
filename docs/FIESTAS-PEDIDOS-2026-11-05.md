# 节日订餐：WhatsApp 发菜单 + 客人在线点餐 + 后厨统计（2026-11-05）

## 页面
| 页面 | 地址 | 谁用 |
|---|---|---|
| 后台管理 | `https://menusol.netlify.app/fiestas.html` | 员工（用菜单系统的同一个账号登录） |
| 客人点餐 | `https://menusol.netlify.app/p/<专属码>` | 客人，从 WhatsApp 消息打开，不用登录 |
| 演示版 | `fiestas.html?demo` | 先试用；数据只存在当前浏览器，不会写入数据库 |

## 文件
- `fiestas/menus.js`：4 天的菜单、儿童套餐、价格、截止日期。**定稿后只需要改这一个文件。**
  菜品的 `key`（例如 `sopa25`）会存进客人的点餐记录，客人开始点餐后不要再改 key。
- `fiestas/img/<key>.jpg`：菜品照片（640px）。新菜只要放一张同名照片；没有照片时显示文字卡片。
- `fiestas/api.js`：数据读写（正式版用 Supabase；`?demo` 用本机存储）。
- `pedido.html`：客人页面，支持西班牙语和加泰罗尼亚语。
- `fiestas.html`：后台，包括订台名单、后厨汇总、按桌明细，可以打印和导出 Excel。
- `supabase/005_fiestas_pedidos.sql`：建表和客人接口；`supabase/005_simulation.mjs` 是本地模拟测试，28 项全部通过。
- `netlify.toml`：新增 `/p/*` → `pedido.html`。

## 上线步骤（一次性）
1. Supabase Dashboard → SQL Editor → 粘贴 `supabase/005_fiestas_pedidos.sql` → Run。
   需要先执行过 004（会用到 `public.set_owner_id`）。脚本在一个事务里，可以重复执行。
2. 部署到 Netlify（和平时一样推送或上传）。
3. 登录 `fiestas.html`，录入一个测试订台，点“预览”，以客人身份点一次餐，确认后台能看到，再删除测试订台。

## 安全设计
- 两张新表 `fiesta_bookings` 和 `fiesta_orders` 只有登录的店主账号能读写（和 004 一样），未登录用户没有任何表权限。
- 客人只能通过两个函数访问：`fiesta_booking(token)` 和 `fiesta_submit(token, …)`。
  专属码是 128 位随机数，一个链接只能看到和修改自己那一桌；返回的数据不包括电话和内部备注。
- 服务器会检查每道菜的份数之和是否等于人数，过了当天（马德里时间）或员工点了“截止点餐”之后就拒绝提交。

## 流程
1. 名单确定后：在后台录入（单条录入，或从 Excel 复制粘贴，列的顺序为：姓名、电话、大人、小孩、桌号）。
2. 每一行点绿色的“发送 WhatsApp”：WhatsApp 会打开，并填好这位客人的消息和链接，按发送即可。
   9 位西班牙号码会自动加 34 区号，外国号码请带 + 号。
3. 客人为每位大人和小孩选择头道、主菜和甜点的数量，可以填写过敏信息，截止前可以随时修改。
4. 后厨汇总显示每道菜的总份数（大人和儿童分开）、Pica-pica 套数（每桌按每 4 人一套计算）和过敏清单；
   按桌明细显示每桌点了什么，以及 Solomillo 等菜品的补差价。都可以打印或导出 Excel。
5. 订台改了人数时：旧的点餐会标记为“人数已变，需重填”，不计入统计，客人重新打开链接后会被提示重新选择。

## 特殊需求（2026-11-05 补充）
原则：特殊需求都由员工在后台处理，客人只负责说明。

- **客人端**：每道菜最后都有一个 “Otra opción / petición especial” 选项，和普通菜一样计入份数，所以“奶奶不吃头道”也能凑齐份数提交。
  选了这一项后，必须在“Alergias, intolerancias o peticiones especiales”里写明需求，否则不能提交。
- **后台**：这桌显示“有特殊需求待处理”，后厨汇总顶部也会提醒。点“改点餐”打开编辑器，可以：
  - 改成**半份**（每道菜都有“整份 / 半份”两个计数）
  - 改成**不要这道**
  - 加一道**菜单外的菜**（输入菜名）
  - 改完把“其他需求”减到 0，保存。
  保存后这桌默认**锁定**，客人打开链接会看到“El restaurante ha confirmado vuestro pedido”和最终内容，不能再改，避免覆盖员工的修改。
  需要让客人重新选时，点“解锁”。“重新开放点餐”整天解锁时，员工已确认的桌会保持锁定。
- **人数变化**：员工改人数后，可以马上在编辑器里调整点餐；也可以让客人用原链接重新选。客人页面会保留之前的选择，只需要补上或减掉差额（多出的会提示 “Sobran N platos”）。
- **代客点餐**：客人打电话点的，也可以由员工直接在后台录入（“代客点餐”）。
- **后厨汇总**：每道菜显示整份数，加上“+ N 个半份”；菜单外的菜、“不要这道”和“待员工确认”分开列出。导出的 Excel 多了一列 “Especiales”。
- 数据格式：特殊项和普通菜放在同一个计数表里：`none`、`otro`、`<菜>~h`（半份）、`x~<菜名>`（菜单外）；员工改过的点餐带 `staff_at` 标记。数据库不需要改动。

## 2026-11-06 补充
### 价格说明
客人页面的介绍和“Otra opción”选项里都写明了：这是固定价格的套餐，要半份或不要某道菜，价格都不变（西班牙语和加泰罗尼亚语都有）。

### 打印和 Excel 用西班牙语
- 后台屏幕上仍然是中文。“后厨汇总”和“按桌明细”打印时会自动换成西班牙语版本（按钮或 Ctrl+P 都一样），标题写 “Resumen de cocina / Detalle por mesa”。
- 导出的 Excel 也是西班牙语，包括状态列。
- 员工写的内部备注（例如“已付定金”）不会出现在打印单和 Excel 里，只在后台屏幕上显示。

### 菜单图片 / PDF（主办客统一统计）
曾经做过“每位同伴自己在系统里点餐”的分享链接（006）。考虑到老年客人和实际习惯，改成由**主办客一个人统计**：006 从未在数据库上运行，相关代码和 SQL 已经全部删除。

- 3 人以上的订台，客人页面会显示 “Compartid el menú con vuestra mesa”（和同桌分享菜单），有两个按钮：
  - **Enviar imagen del menú**（发送菜单图片）：生成一张带照片的长图，包括当天的 pica-pica、头道、主菜、甜点，有小孩时还有儿童套餐，以及价格和“价格固定”的说明。
    手机上会直接弹出分享面板，可以选 WhatsApp；电脑上会下载 JPG。
  - **Descargar PDF**（下载 PDF）：同样的内容，保存成一页 PDF。
- 图片上写着 “Elige un primero, un segundo y un postre y díselo a {主办客}.”（选一个头道、一个主菜、一个甜点，然后告诉主办客），其他人看图片后把选择告诉主办客，主办客在页面上按数量填写并提交。
- 后台的订台名单也有“菜单图片”和“菜单 PDF”按钮（西班牙语，包括儿童套餐，不写主办客名字），员工可以下载后自己发给客人。
- 图片根据 `fiestas/menus.js` 实时生成，菜单定稿后自动更新，不需要重新做图。生成代码在 `fiestas/menu-image.js`；PDF 用 jsPDF 2.5.1（cdnjs），只在点击时加载。

### Pica-pica 拆盘规则（2026-11-06）
- 客人不需要选 pica-pica，按订台人数自动计算（大人 + 小孩，所有订台都算，不管有没有点餐）。
- **每桌盘数 = 人数 ÷ 4 四舍五入（0.5 进位，至少 1 盘）**，人数平均分到各盘，人多的盘排在前面：
  5 → 5，6 → 3+3，7 → 4+3，8 → 4+4，9 → 5+4，10 → 4+3+3，11 → 4+4+3，13 → 5+4+4，14 → 4+4+3+3。
- 小孩也算人数，例如 3 大 1 小 = 1 盘 4 人份。2 人订台就是 1 盘 2 人份。
- 单品有两种算法：
  - **按个数**（croquetas、tostadas 等）：每人 1 个，总数 = 总人数。
  - **按盘**（冷盘沙拉、炸鱿鱼、bravas、embutidos 等）：每盘拼盘配一份，份量跟这盘的人数走（4 人盘就做 4 人份），只统计份数，不数个数。
    在 `menus.js` 里写成 `{ es: 'Calamares a la andaluza', plate: true }`，普通字符串就是按个数。目前草稿里标成按盘的有：Embutidos de Osona、Calamares、Bravas。
- 后厨汇总会显示：总盘数和各尺寸盘的数量（例如“4 人盘 × 4、3 人盘 × 4”）、每种单品的总数、每桌怎么拆。打印版是西班牙语（Bandejas…）。
  按桌明细显示“Pica-pica 2 盘（4+3）”，Excel 的列是 “Pica-pica (bandejas)”，格式为“2 (4+3)”。
- 可以在 `fiestas/menus.js` 的 `picaRules` 里调整：`countKids`（小孩算不算人数）、`perPerson`（每人几个）。

### 出菜当天：Comandas 出菜单（2026-11-06）
- 后台 →“按桌明细”→ **打印出菜单 Comandas（每桌 2 联）**：每桌一页 A4，上半张 **COCINA**（厨房），下半张 **SALA**（跑堂），沿虚线裁开。全部是西班牙语，按桌号排序。
- 按出菜顺序排：Pica-pica（几盘、每盘几人）→ Primer plato → Segundo plato → Postre。每道菜前面有 ☐ 勾选框，每一轮右边有“MARCHAR ☐”（通知厨房开始做）。儿童套餐的菜标 “INF ·”。
- 过敏和特殊要求放在顶部的黑框里；半份、菜单外的菜用粗体，“Sin este plato”（不要这道）用斜体、不带勾选框，还没确认的“Otra opción”加 ⚠ 粗体。
  客人留言印在底部；补差价金额只印在 SALA 联，结账时用。
- 没点餐的桌也会打印（只有 pica-pica，并标明“SIN PEDIDO — tomar nota en la mesa”，意思是到桌再记）。
- 半张放不下的大桌，打印前会实际测量排版，自动改成每联一整页，不会被截断。
- 建议：出菜用 comandas；Agora 只在结账时录入套餐行（Menú × N、Infantil × N、补差价），不再逐道菜录入。

## 2026-11-19 补充：约定到店时间
- 订台表单新增“约定到店时间”（每 15 分钟一档，可以不填）。批量粘贴的第 6 列也可以写时间，例如 14:00、14.30、14h。
- 订台名单多了“到店”一列，名单、按桌明细和出菜单都按到店时间排序（没填时间的排在最后），再按桌号排序。
- 后厨汇总最上面有“约定到店时间”卡片：每个时间段有几桌、几个人，分别是哪几桌。打印的西班牙语版标题是 “Horario de llegada”。
- 出菜单（COCINA / SALA）上写 “LLEGADA 14:00 h”；按桌明细写“到店 14:00”；导出 Excel 第一列是 Hora。
- 发给客人的 WhatsApp 消息会写 “el viernes, 25 de diciembre a las 14:00 h”，客人页面的日期后面也会显示时间。
- **上线前要先在 Supabase 的 SQL Editor 运行 `supabase/007_fiestas_hora.sql`**（加一列，并更新客人读取接口）。没运行之前，系统照常能用，只是填了时间保存时会提示先运行 007。

## 2026-11-19 补充：含酒水规则
- 每个套餐（大人小孩都算）含 1 份饮料（水、refresco 或啤酒），1 瓶葡萄酒（白或红）顶 4 份。例如 8 人：8 份饮料，或 2 瓶酒，或 1 瓶酒 + 4 份饮料。咖啡和额外酒水另收。
- 文字在 `fiestas/menus.js` 的 `FIESTAS.drinks`（西 / 加泰），客人点菜页和菜单图片 / PDF 都会显示。
- SALA 联日期那一行写 “Bebida: 6 (máx. 1 bot. vino)”；按桌明细写“含饮料 6 份，或最多 1 瓶葡萄酒”。

## 2026-11-20 补充：拼盘按小盘出
- 拼盘不再一个大盘整体上，而是每 4 人左右一“套”，每套里每样拼盘各装一小盘。例如 8 人 = 2 套（4 + 4），冷切、大虾、炸猪皮、面包各 2 小盘。
- 出菜单（COCINA / SALA）的 Pica-pica 区每样一行、各有勾选框：“2× Langostinos cocidos (4 + 4 uds)”、“2× Tabla de embutidos… (4 + 4 pers.)”。
- 后厨汇总按每样写总盘数，以及各种份量的盘数或总个数；按桌明细也一样。

## Año Nuevo 2027: borrador y punto de cocción (2026-11-22)

- Menú de Año Nuevo (1/1) actualizado al borrador del restaurante (55,50 €), aún en revisión; fotos pendientes.
  Pica: embutidos de Galicia y tetilla (bandeja), croquetas variadas (2 por persona), gambas al ajillo (bandeja),
  pan de coca con anchoas (2 por persona). Chuletón aprox. 400 g; arroz con medio bogavante por persona.
- Platos con `punto: true` (el chuletón): el cliente elige el punto de cada uno (Poco hecho / Al punto / Muy hecho).
  Se guarda como claves `<key>~p1|p2|p3` dentro del plato, contadas como un plato normal: no hace falta migración.
  `F.expand(lista)` convierte el plato en sus tres variantes; lo usan la página del cliente, el resumen de cocina,
  las comandas (línea en negrita), el editor de pedidos, el Excel y los datos de demo.

## Año Nuevo 2027: segunda versión (2026-11-24)

- Pica: se quitan las gambas al ajillo (no se sirven en cazuela); quedan embutidos + tetilla, croquetas y pan de coca.
- Primeros: crema de marisco con vieira (en vez de brocheta de gambas); los raviolis de salmón pasan a ser `cane1` Canelones negros de rape y gambas (Canelons XL del proveedor).
- Segundos: el chuletón (`chul1`) sale del menú y con él la elección de punto; entra `carr1` Carrillera al vino tinto. El pollo relleno pasa a `pato1` Confit de pato.
- Postres: la mousse de turrón pasa a `coco1` Helado de coco sobre crema catalana.
- El soporte de punto (`punto: true`) se queda en el código por si vuelve un plato a la brasa.
- Ajustes (mismo día): vuelven las gambas al ajillo a la pica (en plato blanco, sin cazuela); canelones con bechamel normal; carrillera con puré de boniato; el arroz pasa a "con bogavante" (bogavante en trozos, no medio por persona).
- Segundo de pescado: la cazuela (`cazu1`, repetía rape, gambas y marisco) pasa a `salm1` Lomo de salmón con salsa de cava, espárragos trigueros y patata panadera. Así quien es alérgico al marisco tiene un pescado. El canelón es una sola pieza XL: "Canelón negro XL…".
- 2026-11-25: pan de coca sin anchoas; croquetas de setas, jamón ibérico y chipirones; el canelón negro de rape y gambas (`cane1`) pasa a `toro1` Canelón XL de rabo de toro (menos marisco en primeros; se mantiene el pulpo).
- 2026-12-01: Reyes (6 de enero) definitivo, 45 €, 2 tapas + 4/4/4. Claves nuevas: `pica6b`, `vent6`, `ravb6` (raviolis de boletus Artipasta), `tart6`, `huer6`, `entr6`, `cala6`, `pael6`, `pfar6` (pollo farcit comprado hecho, al horno), `tira6`, `rosc6`; se mantienen `brow6` y `sorm6` (ahora con cava). Se retiran `pica6`, `huev6`, `mari6`, `cabr6`, `carr6`, `merl6`, `poll6`, `tort6`. El pan se sirve aparte y no figura en el menú. El punto de la carne (`punto`) sigue sin activar para el entrecot.
- 2026-12-01: se activa el punto de la carne para `entr6` (Reyes); el aviso del pedido dice "entrecot" en lugar de "chuletón".
- 2026-12-01: Reyes – los calamares rellenos (`cala6`) pasan a `sepi6` Sepia a la plancha con corazón de alcachofa confitada (el mismo de Navidad, entero) y espárragos trigueros: gusta a la clientela mayor y evita dos platos "rellenos".
- Sepia de Reyes: entera (una por persona, aprox. 250–300 g limpia), con cortes en el lomo, sin ajo y perejil.
- 2026-12-05: Reyes – se añade a la pica "Alcachofas rebozadas con salsa romesco" (por plato). (Un primer intento lo puso por error en Año Nuevo; revertido.)
- 2026-12-07: Año Nuevo – el canelón de rabo de toro (`toro1`) se parecía demasiado a la carrillera; pasa a `polf1` Canelón XXL de pollo de corral con foie y trufa, gratinado con bechamel (proveedor, ref. AC310069, 180 g, caja de 18, 2,50 €/u; 1 por persona). Pendiente la ficha técnica para confirmar alérgenos.
- 2026-12-07: raciones unificadas: langostinos 1/persona; corazón de alcachofa 2/plato; vieiras del senyoret 2/ración; mini berenjenas 1/persona; zamburiñas gratinadas 3/plato; gambas rojas de la paella del señorito 2/ración; trufa de chocolate 3/ración; croquetas 1/persona (Año Nuevo y Reyes, `perPerson: 1`); paella de marisco de Reyes 1 cigala/ración.
- 2026-12-07: Reyes – `pael6` pasa a "Paella de marisco con cigala" (una cigala por ración). Fotos ajustadas a las raciones: seny25 (2 vieiras), zamb26 (3 zamburiñas), paes26 (2 gambas rojas), pael6 (1 cigala).
- 2026-12-07: Año Nuevo – croquetas de la pica: 1 por persona; foto con 4 croquetas. Para el pedido, repartir el total así: setas 50 % (2 de cada 4), cochinillo 25 % (1 de cada 4), chipirones 25 % (1 de cada 4).
