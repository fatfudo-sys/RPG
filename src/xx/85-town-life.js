// 85-town-life.js — 煙雨鎮 life (lane C, docs/modules/town.md §3.5–§4.1, §7.4):
//   people & interaction (F), dialog content, 銅錢 economy, 行囊 items / gear / town buffs, shops, 鏢局 jobs,
//   dojo drills with the real controls, the prologue quest 「拜入雲夢」 (new games start in town as a mortal),
//   respawn points, rumours → map pins, save sub-key `town` with backward compatibility (legacy saves skip the prologue).
// Renders nothing itself: the HUD (80-hud.js) draws the dialog scroll, tracker, markers and coin chip from XX.townLife.
// Works without lane B (XX.town): interactables fall back to the static XX.world.town positions.
const XX = window.XX; if (!XX) return;
const W = XX.world || {}, WT = W.town;
if (!WT || !WT.npcs) { XX.logErr('townLife', new Error('XX.world.town missing — town life disabled')); return; }
const PL = XX.player, P = S.player, C = XX.combat;
const hyp = Math.hypot, clamp = XX.clamp;
const SECT_SPAWN = Object.assign({}, W.spawn || { x: -37, z: -3, yaw: -1.42 });     // the original boot / sect respawn point
const SPAWNS = { home: WT.spawns.home, temple: WT.spawns.temple, sect: SECT_SPAWN,
  // [XX route] 溪畔石龕 (after visiting it once) and 問道坪 (after registering with 雲裳)
  shrine: { x: -176, z: -92, yaw: -2.2 }, camp: { x: -68, z: -160, yaw: 2.2 } };
const toast = m => { try { XX.ui.toast(m); } catch (e) { /* hud missing */ } };
const floatAt = (x, y, z, t, c, s) => { try { XX.ui.floatText(x, y, z, t, c || '#fff6e2', s || .9); } catch (e) { /* hud missing */ } };

// =====================================================================================================
// 1. tables: items, buffs, shops, jobs, rumours, quest
// =====================================================================================================
const ITEMS = {
  pill_11: { name: '止血金創散', kind: 'pill', sell: 10, desc: '回復 120 氣血並止住流血' },
  pill_12: { name: '少林小還丹', kind: 'pill', sell: 24, desc: '回復 260 氣血與 80 內力' },
  pill_13: { name: '聚氣回元散', kind: 'pill', sell: 26, desc: '回復 160 內力' },
  woodSword: { name: '木劍', kind: 'blade', atk: 4, desc: '佩刀・外功 +4' },
  eq_wp_01: { name: '精鋼快意刀', kind: 'blade', element: 'metal', atk: 22, desc: '佩刀・[金]外功 +22，每淬鍊一次再 +6' },
  eq_rb_01: { name: '粗布俠客練功勁裝', kind: 'robe', element: 'earth', hp: 90, pdef: 14, desc: '衣・[土]氣血 +90、外防 +14' },
  it_25: { name: '精鐵淬火石', kind: 'mat', sell: 10, desc: '鐵匠淬鍊佩刀之用' },
  it_43: { name: '磨劍淬鋒磨刀石', kind: 'use', buff: 'whet', sell: 7, desc: '三分鐘內外功 +10%' },
  ration: { name: '乾糧', kind: 'use', buff: 'ration', sell: 2, desc: '五分鐘內氣血回復 +10%' },
  oldIron: { name: '舊鐵料', kind: 'mat', sell: 4, desc: '鐵匠可用它打一把好刀' },
  herb: { name: '艾草', kind: 'mat', sell: 3, desc: '回春堂兩株換一份金創散' },
  oldCoin: { name: '舊錢', kind: 'mat', sell: 5, desc: '一枚生了銅綠的舊錢，或許值得請朝奉看看' },
  antiqueCoin: { name: '前朝古錢', kind: 'mat', sell: 80, desc: '永和當鋪鑑定過的前朝古錢' },
  zlMarrow: { name: '竹靈髓', kind: 'mat', sell: 8, desc: '竹靈身上掉落的青色髓液' },
  foxPelt: { name: '青狐皮', kind: 'mat', sell: 12, desc: '毛色青灰的狐皮' },
  toadVenom: { name: '石蟾酥', kind: 'mat', sell: 10, desc: '回春堂兩份換一顆小還丹' },
  parcel: { name: '鏢局包裹', kind: 'quest', desc: '鏢局託付的包裹' },
  crate: { name: '吳貨郎的貨箱', kind: 'quest', desc: '要交給南渡口的老船夫' },
  letter: { name: '薦書', kind: 'quest', desc: '沈族長親筆的薦書，交給天梯腳問道坪的接引弟子' },
  // [XX route] 登仙之路 (route.md §6.1, §8): the 問道牌 and the 青冥林 materials
  token: { name: '問道牌', kind: 'quest', desc: '千級天梯競者的名牌，至山門前出示' },
  wolfFang: { name: '狼牙', kind: 'mat', sell: 6, desc: '灰狼的犬齒，鎮上人拿來辟邪' },
  boarHide: { name: '山豬皮', kind: 'mat', sell: 8, desc: '粗硬的山豬皮，可做皮甲' },
  spiderSilk: { name: '蛛絲', kind: 'mat', sell: 8, desc: '墨蛛吐的絲，韌而不斷' },
  treeHeart: { name: '古木心', kind: 'mat', sell: 20, desc: '古木精的木心，帶著一縷靈氣' },
  tigerBone: { name: '虎骨', kind: 'mat', sell: 60, desc: '白額山君的骨，價值不菲' },
  // [realms] 凡人境 (realms.md §3): gathering, 野兔, 艾香, 殘頁, breakthrough pill / 天材地寶 / 線香 (§7.4)
  wood: { name: '木材', kind: 'mat', sell: 1, desc: '枯枝劈成的柴薪，客棧與鐵匠鋪收' },
  bamboo: { name: '青竹', kind: 'mat', sell: 2, desc: '新砍的青竹，雜貨鋪收' },
  honeysuckle: { name: '金銀花', kind: 'mat', sell: 3, desc: '清熱的藥草，郎中與茶館用得上' },
  mint: { name: '薄荷', kind: 'mat', sell: 2, desc: '清涼的香草，茶館拿來配新茶' },
  harePelt: { name: '兔皮', kind: 'mat', sell: 4, desc: '野兔的皮毛' },
  hareMeat: { name: '兔肉', kind: 'mat', sell: 3, desc: '許掌櫃收三份，燒一桌酒菜' },
  moxa: { name: '驅妖艾香', kind: 'quest', desc: '阿武給的艾香，在林口點起來，竹靈自會退開' },
  it_38: { name: '武林秘籍殘頁', kind: 'quest', desc: '殘破的內功心法書頁，集齊三頁交給青竹武館秦師父' },
  qingcha: { name: '清茶', kind: 'use', buff: 'tea', sell: 1, desc: '五分鐘內內力回復 +15%' },
  it_44: { name: '安神靜氣紫檀線香', kind: 'use', calm: true, sell: 5, desc: '點起來寧神靜氣，平復「內息紊亂」' },
  pill_01: { name: '易筋鍛骨丹', kind: 'brk', desc: '衝擊後天境時於角色面板勾選服用：成功率 +25%' },
  tr_01: { name: '七葉金創草', kind: 'treasure', sell: 6, desc: '敷服皆可，回復 60 氣血' },
  tr_02: { name: '百年老山野參', kind: 'treasure', desc: '內力修為 +15（凡人境十級以上方受得住），並回復 200 氣血' },
  // [realms STEP 4] breakthrough pills and 天材地寶 (realms.md §7.4)
  pill_02: { name: '先天引氣破關丹', kind: 'brk', desc: '衝擊先天境時於角色面板勾選服用：成功率 +30%' },
  pill_03: { name: '宗師意境破障丹', kind: 'brk', desc: '衝擊武道宗師時於角色面板勾選服用：成功率 +28%' },
  pill_04: { name: '開脈通玄靈丹', kind: 'brk', desc: '引氣入體時服用：成功率 +18%（隨靈根增減）' },
  tr_03r: { name: '先天無漏花（生）', kind: 'mat', desc: '藥性未化，需入丹煉化——回春堂葉郎中可代為煉化' },
  tr_03: { name: '先天無漏花', kind: 'treasure', desc: '已煉化：先天真氣 +2 縷（後天境參悟先天功後服用）' },
  tr_04: { name: '天山千年雪蓮', kind: 'treasure', desc: '氣海化液 +30%，並回復一半內力' },
  tr_07: { name: '玉髓天靈果', kind: 'treasure', desc: '服下立得一級修為（凡胎受不住）' },
  tr_09: { name: '龍血朱果', kind: 'treasure', desc: '體魄永久 +2；天地靈氣亦隨之親近（引氣入體的機緣）' },
  tr_11: { name: '青蓮道心草', kind: 'treasure', desc: '十分鐘內打坐修煉事半功倍（×1.5）' },
  // [realms STEP 5] 仙道 (realms.md §6.1, §6.5, §7.4)
  lingquan: { name: '靈泉水', kind: 'brk', desc: '寒潭泉眼的靈水：引氣入體時作為機緣（成功率 +15%）' },
  // [ch1] 第一章《雲夢問道》物品與裝備
  pill_14: { name: '大還丹', kind: 'pill', sell: 85, desc: '立即回復 650 氣血，並在 5 秒內額外恢復 400 氣血' },
  eq_wp_06: { name: '青竹蜂雲靈劍', kind: 'blade', element: 'wood', atk: 95, spellAtk: 170, desc: '靈品佩劍・[木]外功 +95、法攻 +170' },
  eq_rb_06: { name: '青雲素白鶴氅法衣', kind: 'robe', element: 'wood', hp: 720, pdef: 75, desc: '靈品法衣・[木]氣血 +720、外防 +75' },
  q_jade_pendant: { name: '無名青玉殘佩', kind: 'quest', desc: '父母失蹤前留下的青玉殘佩，刻有斷裂古劍紋，不可丟棄' },
  q_rogue_note: { name: '破損的散修手札', kind: 'quest', desc: '記載「三日前見黑紅劍氣墜入深林，山君雙目赤紅，切莫靠近虎嘯岩……」' },
  q_outer_badge: { name: '外門木質腰牌', kind: 'quest', desc: '雲夢外門弟子憑證，可出入藏經塔一層' },
  q_corrupt_flag: { name: '蝕靈陣旗', kind: 'quest', desc: '幽冥血魔殿用以污染靈脈的邪陣殘旗' },
  q_maple_core: { name: '熾楓妖核', kind: 'mat', sell: 12, desc: '落霞楓谷赤楓狼體內凝結的燥熱妖核' },
  q_ember_leaf: { name: '焦紋靈葉', kind: 'mat', sell: 10, desc: '被蝕靈煞氣灼出焦紋的楓葉妖殘葉' },
  q_jiao_scale: { name: '寒蛟冰鱗', kind: 'mat', sell: 20, desc: '寒潭蛟身上的極寒冰鱗，可調和幽冥毒火' },
  q_sword_seal_frag: { name: '斷劍殘印', kind: 'mat', sell: 15, desc: '劍傀身上散落的殘印，集齊三枚可拼合鎮魂古劍印' },
  q_sword_seal: { name: '鎮魂古劍印', kind: 'quest', desc: '雲夢親傳試煉憑證（共需三枚）' },
  q_secret_order: { name: '血魔密令', kind: 'quest', desc: '韓厲與幽冥血魔殿暗中往來的鐵證' },
  q_sword_heart_jade: { name: '青冥劍心佩', kind: 'quest', desc: '經殘劍靈尊本源劍氣淨化後的劍心佩，暴擊傷害 +8%、攻擊 +4%' },
  q_core_token: { name: '內門親傳玉令', kind: 'quest', desc: '雲夢宗內門親傳弟子最高憑證' },
  q_master_scroll: { name: '師尊賜禮玉簡', kind: 'quest', desc: '峰主親賜的傳承玉簡，記載築基期線索與專屬法門要旨' },
  // ---- Chapter 2 《青州問道・萬宗爭鋒》 items ----
  q2_exit_pass: { name: '雲夢出山令', kind: 'quest', desc: '宗主特批破開護山大陣、經傳送陣或飛舟出山之玉令' },
  q2_array_stone: { name: '陣眼定位靈石', kind: 'mat', sell: 18, desc: '點亮青州據點傳送陣眼，啟用瞬移通道' },
  q2_boat_core: { name: '飛舟靈核', kind: 'mat', sell: 60, desc: '驅動雲海飛舟升級至鎏金穿雲舟之核心陣珠' },
  q2_annex_flag: { name: '宗門奪脈陣旗', kind: 'quest', desc: '攻破敵對資源點後插旗宣示吞併並導流靈脈' },
  q2_beast_talisman: { name: '御獸靈符', kind: 'mat', sell: 20, desc: '於靈獸氣血低於 25% 時施放以契約收服' },
  q2_vein_map: { name: '青州靈脈輿圖', kind: 'quest', desc: '標註青州上中下游靈脈走向與異常抽靈點' },
  q2_bixia_key: { name: '碧霞遺府玉鑰', kind: 'quest', desc: '開啟碧霞散人遺府內殿封印之鑰' },
  q2_t2_invite: { name: '青州附屬大比請帖', kind: 'quest', desc: '突破築基後參加三等升二等宗門大比之憑證' },
  q2_t2_badge: { name: '二等上宗真傳令牌', kind: 'quest', desc: '正式晉升二等上宗真傳弟子之身份玉牌' },
  q2_parents_diary: { name: '鎮劍夫婦血書殘卷', kind: 'quest', desc: '記載父母追蹤幽冥血魔殿總壇至「幽州」之遺書' },
  q2_t1_invite: { name: '仙門論劍大比玉牒', kind: 'quest', desc: '參與青州天道演武島一等大宗晉升大比之資格' },
  q2_t1_seal: { name: '一等大宗親傳道印', kind: 'quest', desc: '第二章終極憑證，開啟第三章進軍中州與幽州尋親' },
  // referenced datapack treasures / items / pills / gear
  tr_05: { name: '九葉還魂靈芝', kind: 'mat', sell: 45, desc: '地品靈草，靈森靈田產出' },
  tr_06: { name: '紫猴花', kind: 'mat', sell: 40, desc: '煉製天地築基丹主藥之一' },
  tr_08: { name: '腐骨千蛛毒花', kind: 'mat', sell: 50, desc: '陰煞萬骨洞產出之玄品毒草' },
  tr_10: { name: '黃龍萬年精芝', kind: 'mat', sell: 65, desc: '上游靈山產出之地品靈芝' },
  tr_12: { name: '九轉還陽鳳尾草', kind: 'mat', sell: 90, desc: '結丹聖藥，天品靈草' },
  tr_18: { name: '烏金玄鐵錠', kind: 'mat', sell: 30, desc: '煉器玄鐵礦料' },
  tr_19: { name: '萬載寒鐵母晶', kind: 'mat', sell: 42, desc: '玄品礦材' },
  tr_20: { name: '青竹靈玉礦', kind: 'mat', sell: 38, desc: '升級雲海飛舟之靈礦' },
  tr_21: { name: '雷擊千年桃木心', kind: 'mat', sell: 44, desc: '玄品木系靈材' },
  tr_22: { name: '赤銅炎晶石', kind: 'mat', sell: 48, desc: '丹霞火峰產出' },
  tr_23: { name: '空冥空間玄石', kind: 'mat', sell: 85, desc: '升級三階破陣戰舟之稀缺空間礦' },
  tr_24: { name: '庚金太白神鐵', kind: 'mat', sell: 80, desc: '太古劍修洞府產出之劍材' },
  tr_25: { name: '天外星辰隕鐵', kind: 'mat', sell: 120, desc: '升級三階破陣戰舟之天品礦' },
  tr_27: { name: '血海幽冥魔晶', kind: 'mat', sell: 75, desc: '魔道靈脈凝聚之地品魔晶' },
  tr_33: { name: '赤炎火狐妖丹', kind: 'mat', sell: 40, desc: '火系靈獸內丹' },
  tr_34: { name: '劇毒蜈蚣千足囊', kind: 'mat', sell: 35, desc: '靈品毒囊' },
  tr_35: { name: '三階墨蛟龍筋', kind: 'mat', sell: 70, desc: '水系地品靈材' },
  tr_36: { name: '三階妖虎嗜血丹', kind: 'mat', sell: 68, desc: '地品妖丹' },
  tr_37: { name: '玄龜萬載背甲片', kind: 'mat', sell: 78, desc: '護身玄甲靈材' },
  tr_38: { name: '天蠶冰絲靈繭', kind: 'mat', sell: 65, desc: '冰系靈繭' },
  tr_39: { name: '幽冥血蠶神絲', kind: 'mat', sell: 92, desc: '血魔分壇地品靈絲' },
  tr_45: { name: '地肺地火火種', kind: 'mat', sell: 55, desc: '煉製天地築基丹火引' },
  tr_46: { name: '玄陰真水靈液', kind: 'mat', sell: 72, desc: '水系地品真液' },
  tr_47: { name: '紫霄神雷精魄', kind: 'mat', sell: 110, desc: '天品雷系精魄' },
  tr_50: { name: '萬年鐘乳靈乳液', kind: 'mat', sell: 60, desc: '煉製天地築基丹靈乳' },
  tr_53: { name: '九幽冥河鬼水', kind: 'mat', sell: 88, desc: '陰屬性地品精華' },
  tr_55: { name: '青蓮劍意殘碑拓片', kind: 'mat', sell: 95, desc: '太古劍修傳承拓片' },
  tr_62: { name: '武道真意石碑晶屑', kind: 'mat', sell: 90, desc: '蘊含武道真意之晶屑' },
  it_15: { name: '簡易聚靈打坐陣盤', kind: 'mat', sell: 50, desc: '輔助聚靈打坐之陣盤' },
  it_18: { name: '青雲小劍陣旗組', kind: 'mat', sell: 80, desc: '五支連攜劍陣旗' },
  it_20: { name: '定點空間傳送符盤', kind: 'mat', sell: 120, desc: '天品傳送陣盤' },
  it_24: { name: '宗門護山大陣核心鑰', kind: 'quest', desc: '掌控護山大陣啟閉之仙傳鑰' },
  it_40: { name: '四階靈獸口糧靈丸', kind: 'mat', sell: 25, desc: '餵養契約靈獸提升忠誠與護礦力' },
  it_41: { name: '古修士洞府尋寶圖', kind: 'mat', sell: 45, desc: '標記古修遺府秘寶位置' },
  it_42: { name: '定風波玄晶避塵珠', kind: 'mat', sell: 55, desc: '東海航行避風定浪靈珠' },
  it_50: { name: '下品靈石', kind: 'mat', sell: 10, desc: '修仙界通用靈石貨幣' },
  it_51: { name: '中品靈石', kind: 'mat', sell: 100, desc: '靈氣充盈之中品靈石' },
  it_52: { name: '上品靈石', kind: 'mat', sell: 500, desc: '上游主脈所產之上品靈石' },
  it_56: { name: '青雲劍宗內門劍令', kind: 'quest', desc: '青雲御劍宗一等真傳信物' },
  it_57: { name: '玄清天師道籙牌', kind: 'quest', desc: '玄清符陣閣一等真傳信物' },
  it_58: { name: '萬獸谷妖王血牙令', kind: 'quest', desc: '萬獸妖修谷一等真傳信物' },
  it_59: { name: '幽冥血魔令', kind: 'quest', desc: '幽冥血魔殿分壇鐵證令牌' },
  it_61: { name: '百草谷藥王青玉牌', kind: 'quest', desc: '百草丹毒谷一等真傳信物' },
  it_63: { name: '七宗昇仙大比推薦令', kind: 'quest', desc: '青州仙門論劍推薦憑證' },
  pill_16: { name: '煉氣聚靈丹', kind: 'pill', desc: '靈品回復丹藥' },
  pill_45: { name: '黃龍築基修為丹', kind: 'pill', desc: '靈品修為丹藥' },
  pill_47: { name: '聚靈洗脈靈丹', kind: 'pill', desc: '玄品洗脈靈丹' },
  eq_wp_07: { name: '天師桃木雷符劍', kind: 'gear', slot: 'weapon', element: 'metal', atk: 24, spellAtkFlat: 26, desc: '玄清符陣閣玄品法劍・[金/雷]' },
  eq_wp_09: { name: '玄陰離火雙儀扇', kind: 'gear', slot: 'weapon', element: 'fire', atk: 28, spellAtkFlat: 34, desc: '二等上宗晉升賜禮・[火]地品法寶' },
  eq_wp_10: { name: '白虎噬血妖爪套', kind: 'gear', slot: 'weapon', element: 'metal', atk: 36, crit: 5, desc: '萬獸妖修谷地品爪套・[金]' },
  eq_wp_12: { name: '神農骨火丹藥杖', kind: 'gear', slot: 'weapon', element: 'wood', atk: 22, spellAtkFlat: 38, desc: '百草丹毒谷地品法杖・[木]' },
  eq_rb_07: { name: '玄清紫陽八卦天師袍', kind: 'gear', slot: 'robe', element: 'earth', hp: 220, pdef: 16, desc: '玄清符陣閣玄品法袍・[土]' },
  eq_rb_09: { name: '朱雀玄冰雙紋靈袍', kind: 'gear', slot: 'robe', element: 'water', hp: 320, pdef: 22, desc: '二等上宗晉升賜禮・[水]地品靈袍' },
  eq_oh_06: { name: '八陣靈樞羅盤', kind: 'gear', slot: 'offhand', element: 'water', spellAtkFlat: 18, cdr: 4, desc: '青州論劍魁首賜寶・[水]' },
  // ---- Crafting (Alchemy & Forging) items ----
  it_27: { name: '護爐穩火符', kind: 'mat', sell: 24, desc: '煉丹／煉器輔材：成功率 +12%、失敗返還半數材料，強化 +7 以上可防掉階' },
  it_compass: { name: '尋脈靈氣盤', kind: 'use', auraTool: 'compass', sell: 35, desc: '使用後 10 分鐘內即時顯示腳下靈氣值、五行偏向與 5 分鐘潮汐爆發點' },
  it_aura_talisman: { name: '測靈符', kind: 'use', auraTool: 'board', sell: 12, desc: '使用後立即揭示全圖所有靈脈熱點本輪 5 分鐘潮汐倍率排行榜' },
  pill_41: { name: '聚氣培元丹', kind: 'pill', sell: 28, xp: 60, healMp: 120, desc: '服下增修為 +60 並回復 120 內力' },
  pill_18: { name: '九轉還魂仙丹', kind: 'pill', sell: 260, healHp: 1800, healMp: 600, xp: 450, desc: '天品聖藥：回滿大量氣血內力並增修為 +450' },
  eq_wp_02: { name: '玄鐵長劍', kind: 'blade', element: 'metal', atk: 42, spellAtk: 25, desc: '二階靈品・[金]外功 +42、法攻 +25' },
  eq_rb_02: { name: '青竹靈袍', kind: 'robe', element: 'wood', hp: 260, pdef: 28, desc: '二階靈品・[木]氣血 +260、外防 +28' },
  eq_wp_14: { name: '庚金太白誅邪劍', kind: 'gear', slot: 'weapon', element: 'metal', atk: 145, spellAtkFlat: 210, crit: 8, desc: '五階天品仙劍・[金]外功 +145、法攻 +210、暴擊 +8%' },
  eq_rb_14: { name: '星辰玄甲仙袍', kind: 'gear', slot: 'robe', element: 'metal', hp: 1180, pdef: 115, desc: '五階天品仙袍・[金]氣血 +1180、外防 +115' },
  // ---- [Wave B] 靈田種田：食物、靈魚、肥料與 16 種種子 ----
  spiritFish: { name: '錦紋靈鯉', kind: 'use', buff: 'farm_meal', sell: 18, desc: '湖渠捕獲的靈魚，食用回氣血並可作肥田靈料' },
  fert_spirit: { name: '靈土花肥', kind: 'mat', sell: 14, desc: '施肥後靈田生長速度 +35%、高品質機率提升' },
  crop_rice: { name: '煙雨靈稻', kind: 'use', buff: 'farm_meal', sell: 12, desc: '[土]香甜靈稻，食用 5 分鐘氣血回復 +25%' },
  crop_wheat: { name: '金穗靈麥', kind: 'use', buff: 'farm_meal', sell: 14, desc: '[金]靈麥磨粉，食用 5 分鐘氣血回復 +25%' },
  crop_veg: { name: '翠玉時蔬', kind: 'use', buff: 'ration', sell: 9, desc: '[水]鮮嫩青蔬，食用 5 分鐘氣血回復 +10%' },
  crop_yam: { name: '玉髓靈薯', kind: 'use', buff: 'farm_meal', sell: 18, desc: '[土]滋補靈薯，食用提升氣血回復' },
  crop_peach: { name: '雲夢仙桃', kind: 'use', buff: 'peach_aura', sell: 45, desc: '[木]仙果珍品，食用 10 分鐘內力與氣血回復大幅提升' },
  crop_firefruit: { name: '赤霞火棗', kind: 'use', buff: 'fire_fruit', sell: 52, desc: '[火]火系靈果，食用 5 分鐘外功與法攻 +12%' },
  seed_rice: { name: '煙雨靈稻種', kind: 'mat', sell: 3, desc: '凡田可種・土行食物種子' },
  seed_wheat: { name: '金穗靈麥種', kind: 'mat', sell: 3, desc: '凡田可種・金行食物種子' },
  seed_veg: { name: '翠玉時蔬種', kind: 'mat', sell: 2, desc: '凡田可種・水行食物種子' },
  seed_yam: { name: '玉髓靈薯種', kind: 'mat', sell: 4, desc: '凡田可種・土行食物種子' },
  seed_peach: { name: '雲夢仙桃種', kind: 'mat', sell: 12, desc: '黃階以上可種・木行仙果' },
  seed_firefruit: { name: '赤霞火棗種', kind: 'mat', sell: 14, desc: '黃階以上可種・火行靈果' },
  seed_herb: { name: '艾草種', kind: 'mat', sell: 2, desc: '凡田可種・木行藥草' },
  seed_honeysuckle: { name: '金銀花種', kind: 'mat', sell: 3, desc: '凡田可種・水行藥草' },
  seed_mint: { name: '薄荷種', kind: 'mat', sell: 3, desc: '凡田可種・水行藥草' },
  seed_tr01: { name: '七葉金創草種', kind: 'mat', sell: 5, desc: '凡田可種・木行靈草' },
  seed_tr02: { name: '百年野參種', kind: 'mat', sell: 15, desc: '黃階以上可種・土行靈參' },
  seed_tr06: { name: '紫猴花種', kind: 'mat', sell: 20, desc: '玄階以上可種・木行築基主藥' },
  seed_tr05: { name: '九葉靈芝種', kind: 'mat', sell: 24, desc: '玄階以上可種・木行地品靈草' },
  seed_tr11: { name: '青蓮道心草種', kind: 'mat', sell: 30, desc: '地階以上可種・水行悟道靈草' },
  seed_tr10: { name: '黃龍精芝種', kind: 'mat', sell: 36, desc: '地階以上可種・土行地品靈芝' },
  seed_tr12: { name: '九轉鳳尾草種', kind: 'mat', sell: 55, desc: '天階仙田可種・火行結丹聖藥' }
};
// [realms STEP 5] 築基 / 金丹 / 元嬰 pills (T5–T7): data only — no source in this version (debug.give)
try { const BP = XX.DB && XX.DB.breakPills; if (BP) for (const id of ['pill_05', 'pill_06', 'pill_07', 'pill_08', 'pill_09', 'pill_10']) if (BP[id] && !ITEMS[id]) ITEMS[id] = { name: BP[id].name, kind: 'brk', desc: ({ 5: '衝擊築基期', 6: '衝擊金丹期', 7: '衝擊元嬰期' }[BP[id].T] || '衝關') + '時於角色面板服用' + (BP[id].required ? '（必需）' : '') + '：成功率 +' + BP[id].bonus + '%' }; } catch (e) { /* data */ }
const iname = id => (ITEMS[id] && ITEMS[id].name) || (XX.DB && XX.DB.pill && XX.DB.pill[id] && XX.DB.pill[id].name) || id;
const BUFFS = {
  food: { name: '酒足飯飽', ch: '食', dur: 600, mods: { hpRegen: 30 }, desc: '氣血回復 +30%' },
  ration: { name: '乾糧果腹', ch: '糧', dur: 300, mods: { hpRegen: 10 }, desc: '氣血回復 +10%' },
  tea: { name: '清茶醒神', ch: '茶', dur: 300, mods: { mpRegen: 15 }, desc: '內力回復 +15%' },
  bless: { name: '土地庇佑', ch: '佑', dur: 300, mods: { move: 10, hpRegen: 20 }, desc: '移動 +10%、氣血回復 +20%' },
  whet: { name: '刀鋒淬亮', ch: '鋒', dur: 180, mods: { physAtk: 10 }, desc: '外功 +10%' },
  farm_meal: { name: '靈膳滋養', ch: '膳', dur: 300, mods: { hpRegen: 25 }, desc: '氣血回復 +25%' },
  peach_aura: { name: '仙桃清韻', ch: '桃', dur: 600, mods: { hpRegen: 35, mpRegen: 35 }, desc: '氣血與內力回復 +35%' },
  fire_fruit: { name: '赤霞燃勁', ch: '霞', dur: 300, mods: { physAtk: 12, spellAtk: 12 }, desc: '外功與法攻 +12%' }
};
const PRICE = { refine: 30, pill_01: 150, tr_02: 120, it_44: 15, pill_11: 24, pill_12: 56, pill_13: 60, it_25: 20, it_43: 15, it_compass: 60, it_aura_talisman: 20, ration: 4, eq_rb_01: 90, food: 8, tea: 2, rest: 10, incense: 5, ferry: 2, rumor: 3, forge: 30, forgeNoIron: 80, up: [40, 60, 80] };
const DROPS = { zhuling: 'zlMarrow', qinghu: 'foxPelt', shichan: 'toadVenom', huilang: 'wolfFang', yezhu: 'boarHide', mozhu: 'spiderSilk', gumu: 'treeHeart', shanjun: 'tigerBone' };
const DROP_SURE = { gumu: 1, shanjun: 1 };                   // [XX route] always drop
const FOREST_Z = { forestEdge: 1, forestW: 1, forestDeep: 1, shrineWood: 1, den: 1 };
const JOBS = [
  { id: 'd_letter', kind: 'deliver', name: '送家書', text: '把一封家書送到織布人家的林大娘手上。', target: 'linDaniang', reward: 15 },
  { id: 'd_tea', kind: 'deliver', name: '送新茶', text: '把一包明前新茶送到臨水客棧許掌櫃處。', target: 'xu', reward: 12 },
  { id: 'd_receipt', kind: 'deliver', name: '送鏢銀收據', text: '把鏢銀收據交給永和當鋪的錢朝奉。', target: 'qian', reward: 20 },
  { id: 'h_zl', kind: 'hunt', name: '清剿竹靈', text: '林口竹叢的竹靈擾人，擊退五隻。', type: 'zhuling', need: 5, reward: 30, at: 'forestEdge' },
  { id: 'h_fox', kind: 'hunt', name: '獵青狐', text: '青狐夜裡偷雞，擊退三隻。', type: 'qinghu', need: 3, reward: 36, at: 'forestW' },
  { id: 'h_toad', kind: 'hunt', name: '除石蟾', text: '碧玉湖畔石蟾傷人，在湖邊擊退三隻。', type: 'shichan', zone: 'lake', need: 3, reward: 40, at: 'lake' },
  { id: 'h_elite', kind: 'hunt', name: '懸賞精英', text: '青冥林或碧玉湖出沒的精英妖物，擊敗一隻。', elite: true, need: 1, reward: 60, item: 'pill_12', at: 'forestW' }
];
// [realms] 鎮上差事 (realms.md §3.4): one active task per giver, offered again 60 s after a hand-in. 修為 = XX.realm.taskXp(base)
// (凡人 base + 4·lv; 後天+ half a kill, at most 2 paid hand-ins per giver per in-game day — RC-6)
const TASKS = [
  { id: 'g_wood', giver: 'xu', name: '劈柴', need: { wood: 6 }, coins: 15, base: 30, text: '客棧灶下的柴火見底了，幫我收六捆木材來。', done: '好柴！今晚的灶火有著落了。' },
  { id: 'g_bamboo', giver: 'wu', name: '收青竹', need: { bamboo: 5 }, coins: 18, base: 30, scrap: 'wu', text: '編竹器要青竹，砍五根來，竹叢在鎮東、鎮西的荒地邊。', done: '青竹收下了。' },
  { id: 'g_herb', giver: 'ye', name: '採藥', need: { flower: 6 }, coins: 20, base: 34, scrap: 'ye', text: '藥櫃空了，採六株花草來——艾草、金銀花、薄荷都行。', done: '藥性正好，辛苦了。' },
  { id: 'g_tea', giver: 'lian', name: '新茶', need: { mint: 3, honeysuckle: 3 }, item: ['qingcha', 2], base: 30, text: '想試一款新茶，要三株薄荷、三株金銀花。', done: '香！這兩壺清茶你帶著。' },
  { id: 'g_coal', giver: 'zhou', name: '送柴炭', need: { wood: 8 }, item: ['it_25', 1], base: 34, text: '爐火要旺，送八捆木材來，給你一塊淬火石。', done: '爐火旺了。淬火石拿去。' },
  { id: 'r_hare', giver: 'xuDaniang', name: '野兔擾田', hunt: 5, coins: 12, item: ['ration', 1], base: 30, text: '野兔把菜啃得精光！到東郊草坡或西園荒地趕走五隻。', done: '菜畦總算清靜了，這些你拿著。' }
];
const FLOWERS = ['herb', 'honeysuckle', 'mint'];
// [realms] 秦師父's 兵器百解 lessons (§3.3): one-time, in order; 修為 counts as a town task (src 'quest')
const LESSONS = [
  { n: '握兵', text: '佩上兵器（或赤手空拳），普攻打中二十下。', goal: 20, prof: 30, xp: 30 },
  { n: '三連', text: '三十息之內，打出五套完整的普攻三連。', goal: 5, prof: 30, xp: 40, limit: 30 },
  { n: '身法', text: '我舉杖時，看準時機閃避，五次。', goal: 5, prof: 30, xp: 40 },
  { n: '招式', text: '近戰技、遠程技各命中五次。', goal: 10, prof: 30, xp: 50 },
  { n: '實戰', text: '四分鐘內，到鎮外荒地獵十隻野兔。', goal: 10, prof: 40, xp: 60, limit: 240 }
];
const RUMORS = [
  { id: 'vista', name: '觀瀑台', x: -40, z: -4, line: '宗門廣場西緣有座觀瀑台，正對雲夢飛瀑。聽說晨霧散開的那一刻，瀑前會掛一道彩虹。' },
  { id: 'lotus', name: '蓮灣', x: -88, z: 8, line: '碧玉湖西邊有片蓮灣，夏夜裡蓮燈漂滿水面……只是湖邊的石蟾凶得很。' },
  { id: 'shrine', name: '溪畔石龕', x: -181, z: -86, line: '竹林深處的溪水邊有座石龕，供的是哪路神仙，誰也說不清。' },
  { id: 'spires', name: '雙筍峰', x: -146, z: 44, line: '湖北岸兩座石筍並立，山上的仙師說，那是一對劍侶所化。' },
  { id: 'xia', name: '落霞亭', x: 177, z: -71, line: '楓谷盡頭有座落霞亭。黃昏時整座山谷紅得像火，可惜赤楓狼也多。' },
  { id: 'cold', name: '寒潭', x: -108, z: 176, line: '後山寒潭終年不凍，潭底據說臥著一條蛟，冷氣能凍裂刀刃。' },
  { id: 'tomb', name: '劍冢', x: 150, z: 182, line: '劍冢埋著前代劍修的殘劍，夜裡常有劍鳴……千萬別獨自上去。' },
  { id: 'tianti', name: '千級天梯', x: -42, z: -166, line: '山門的路斷了，聽說要穿過青冥林，從天梯腳上千級天梯。' },
  { id: 'shanjun', name: '虎嘯岩', x: -284, z: -246, line: '青冥林西邊的虎嘯岩，住著一頭吊睛白額的山君。' },
  { id: 'star', name: '摘星樓', x: -224, z: -24, line: '主峰之巔有座摘星樓。能上得去的，都是真正的仙人了。' }
];
const MAIN = [
  { t: '晨起', x: '與沈嬸說話', k: 'npc', id: 'shenShen' },
  { t: '行囊', x: '查看柴房', k: 'prop', id: 'woodshed' },
  { t: '族長之召', x: '過歸家橋，到沈氏祠堂見族長', k: 'npc', id: 'elder' },
  { t: '青竹三式', x: '在青竹武館練成 普攻／閃避／武技', k: 'npc', id: 'qin' },
  { t: '順水鏢局', x: '到順水鏢局見鏢師阿武', k: 'npc', id: 'awu' },
  { t: '竹林驚擾', x: '出鎮西柵門，到林口竹叢點起驅妖艾香，取回貨箱', k: 'prop', id: 'crate' },
  { t: '渡口送件', x: '把貨箱交給南渡口的老船夫', k: 'npc', id: 'boatman' },
  { t: '薦書', x: '回沈氏祠堂見族長', k: 'npc', id: 'elder' },
  { t: '登仙之路', x: '出西柵門，穿過青冥林，往天梯腳的問道坪', k: 'npc', id: 'yunshang' },     // [XX route] sub-stages: XX.route.life.quest()
  { t: '自由修行', x: '御劍遨遊，或往後山、楓谷歷練', k: null }
];
const MORTAL_FAC = { jw: 1, jn: 1, mo: 1, mu: 1 };   // 江湖 factions a mortal may learn: 兵器百解 經脈心法 佛道武林 毒影刺殺
const SEAL = { shenShen: '沈', elder: '沈', qin: '秦', awu: '武', xu: '許', zhou: '周', ye: '葉', wu: '吳', lian: '蓮', qian: '錢', xubo: '徐', xuDaniang: '許', linDaniang: '林', ashun: '順', zhao: '趙', boatman: '船', yunshang: '雲' };
const BARKS = {
  washer: ['這河水清，衣裳洗得白。', '聽說沈家的孩子要上山了？'], fisher: ['噓——魚要上鉤了。', '雲海底下也有魚，你信不信？'],
  kid1: ['仙人！仙人會飛！', '我長大也要上山學劍！'], kid2: ['捉迷藏，你當鬼！', '橋那頭有賣糖人的！'],
  peddler: ['針頭線腦、胭脂水粉——', '擔子重，借過借過。'], scholar: ['小橋流水人家……此句當真寫的是這裡。', '仙門收徒，不考文章麼？'],
  chess1: ['觀棋不語真君子。', '這一步……妙啊。'], chess2: ['老夫這條大龍，活了！', '後生，你可會下棋？'],
  flower: ['買枝花吧，剛摘的白蘭。', '煙雨天，花香得最久。'], umbrella: ['這雨，下得人心都軟了。', '小心腳下青石滑。'],
  trainee1: ['師父說，馬步要紮穩。', '哈！嘿！'], trainee2: ['再來！', '你也是來學武的？'],
  watchman: ['天乾物燥，小心火燭——', '三更天，早些歇著吧。'], boatPoler: ['坐穩嘍——', '這條河，我撐了四十年。'],
  // [AD-13] the wider roster (bark groups: W.town.npcs[].bk)
  boatGirl: ['搖啊搖，搖到外婆橋——', '要搭船去渡口坐老船夫的，我這是自家的船。'], washer2: ['今兒的菱角新鮮，晚上煮來下酒。', '河埠頭的石階滑，小心些。'],
  fruit: ['枇杷、楊梅，剛從山腳摘的！', '嚐一顆？不甜不要錢。'], umbrellaSell: ['煙雨天，一把油紙傘少不得。', '桐油刷了三遍，不漏雨。'],
  fan: ['團扇、摺扇，都是自家糊的。', '扇面上的荷花，是我娘畫的。'], bun: ['包子剛出籠，熱乎著呢！', '肉包兩文，菜包一文——今兒個只看不賣。'],
  stroll: ['好一條玉帶河。', '聽說山上的仙人能踏雲而行。'], stroll2: ['過了橋就是娘家，走慣了。', '這雨細得像針，不撐傘也罷。'],
  teaGuest: ['阿蓮的茶，泡得比城裡還好。', '聽說竹林那邊鬧妖？'], storyteller: ['話說那雲夢宗開山祖師，一劍斷雲……', '欲知後事如何，且聽下回分解。'],
  wellKid: ['井裡有月亮！', '我們在比誰丟的石子響！'], porter: ['借過——擔子重！', '這一擔是送去客棧的米。'],
  farmer: ['春雨貴如油，田裡的秧該插了。', '出了西柵門就是青冥林，少往深處走。'], oldman: ['老了，走兩步歇三步。', '這鎮子，我看了七十年，越看越好看。'],
  nightGuest: ['客棧的黃酒，暖身子。', '夜裡的河，比白天還好看。'], waiter: ['客官裡邊請——', '灶上還溫著一壺酒。'],
  scholar2: ['夜雨剪春韭……', '燈下讀書，聽雨最宜。'], lamp: ['夜路黑，跟著燈走。', '橋頭石階滑，當心。'], lamp2: ['給爹送燈去。', '燈籠是我自己糊的，好看麼？']
};
// [AD-23] engine rabbits never spawn in, wander into or flee into the town shelf (engine rbInitCand / rbSpawnNear / rbFlower /
// rbNextHop ask this through xxCall, game mode only); 2 m margin so they do not sit on the boundary walls either
window.XX_noRabbit = function (x, z) {
  const t = XX.world && XX.world.town, R = XX.world && XX.world.route;
  if (R && R.forestMask && R.forestMask(x, z) > .15) return true;      // [XX route] no rabbits in 青冥林 (wolves eat them)
  // [XX route AD12] nor at 林口 (the forestEdge zone, 6 m margin), nor on the 選拔 plaza / 神道 / 山門前 forecourt
  const fx = x + 112, fz = z + 262; if (fx * fx + fz * fz < 42 * 42) return true;
  if (x * x + z * z < 56 * 56 || (x > -14 && x < 14 && z > -70 && z < -20)) return true;
  // [realms] nor in the 野兔 meadows (+4 m): only the huntable 野兔 live there
  { const Z = XX.world && XX.world.zones; if (Z) for (let i = 0; i < Z.length; i++) { const q = Z[i]; if (q.kind === 'meadow' && Math.hypot(x - q.x, z - q.z) < q.r + 4) return true; } }
  return !!(t && t.isTown && (t.isTown(x, z) || t.isTown(x + 2, z) || t.isTown(x - 2, z) || t.isTown(x, z + 2) || t.isTown(x, z - 2)));
};
const barkOf = n => BARKS[n.id] || (n.bk && BARKS[n.bk]) || ['……'];

// =====================================================================================================
// 2. state + save (`yunmeng.save.v1` → key `town`, §4.1)
// =====================================================================================================
const TOWN_V = 1;
function blank(born) { return { v: TOWN_V, born, coins: 0, bag: {}, gear: { blade: null, robe: null }, main: 0, dojo: 0, flags: {}, job: null, jobsDone: 0, sect: false, respawn: 'home', buffs: {}, up: {},
  tasks: {}, taskCd: {}, day: 0, paid: {}, stock: {}, paidT: {}, pt: 0, gn: {} }; }    // [realms] 鎮上差事 (active / cooldown s), in-game day, paid hand-ins per giver in the current 20-min play window (+ its start, paidT), shop stock today, play seconds (pt), gather-node seconds left (gn)
function legacy(born) { const t = blank(born || 'legacy'); t.sect = true; t.main = 9; t.respawn = 'sect'; t.flags.freeHide = 1; return t; }
function playerProgress() {
  try {
    const s = XX.save.get('player', null); if (!(s && s.lv >= 1)) return false;
    if (s.lv > 1 || s.exp > 0 || s.prog || (s.stones | 0) > 0 || Object.keys(s.learned || {}).length > 4) return true;
    const rs = XX.save.get('realm', null); if (rs && rs.m && ((rs.m.lv | 0) > 1 || (rs.m.r | 0) > 0 || +rs.m.xp > 0)) return true;   // [realms]
    // [L4] a saved position without a `town` key is a pre-town save (this build writes `town` before any `pos`):
    // that player is by definition a sect disciple, even one who has not earned anything yet
    const p = XX.save.get('pos', null); return !!(p && isFinite(p.x) && isFinite(p.z));
  } catch (e) { return false; }
}
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
function migrate(t) {                      // fill / repair fields in place; unknown fields are preserved
  const b = blank(typeof t.born === 'string' ? t.born : 'town');
  for (const k in b) if (t[k] === undefined || (b[k] !== null && typeof t[k] !== typeof b[k]) || (isObj(b[k]) && !isObj(t[k]))) t[k] = b[k];
  t.v = Math.max(TOWN_V, t.v | 0); t.coins = Math.max(0, Math.round(+t.coins || 0)); t.main = clamp(t.main | 0, 0, 9); t.dojo = (t.dojo | 0) & 7;
  if (!SPAWNS[t.respawn]) t.respawn = t.sect ? 'sect' : 'home';
  for (const k in t.bag) { const n = t.bag[k] | 0; if (n > 0 && ITEMS[k]) t.bag[k] = n; else delete t.bag[k]; }
  if (!isObj(t.gear)) t.gear = { blade: null, robe: null };
  for (const sl of ['blade', 'robe']) { const g = t.gear[sl]; if (g && !(isObj(g) && ITEMS[g.id] && ITEMS[g.id].kind === sl)) t.gear[sl] = null; else if (g === undefined) t.gear[sl] = null; }
  for (const k in t.buffs) if (!BUFFS[k] || !(+t.buffs[k] > 0)) delete t.buffs[k];
  if (t.job && !(isObj(t.job) && JOBS.find(j => j.id === t.job.id))) t.job = null;
  if (t.sect) t.main = 9;
  for (const k in t.tasks) if (!TASKS.find(q => q.id === k) || !isObj(t.tasks[k])) delete t.tasks[k];
  for (const k in t.taskCd) if (!(+t.taskCd[k] > 0)) delete t.taskCd[k];
  t.day = Math.max(0, t.day | 0);
  t.pt = Math.max(0, +t.pt || 0);
  for (const k in t.paidT) if (!(+t.paidT[k] >= 0)) delete t.paidT[k];
  for (const k in t.gn) { const v = +t.gn[k]; if (v > 0) t.gn[k] = Math.min(120, v); else delete t.gn[k]; }
  // [realms] old saves at s5 get the 驅妖艾香 (realms.md §3.5)
  if (t.main === 5 && !t.flags.crate && !t.flags.moxaLit && !(t.bag.moxa > 0)) t.bag.moxa = 1;
  return t;
}
let ST = null;
function loadState() {
  const t = XX.save.get('town', null);
  if (isObj(t) && (typeof t.main === 'number' || typeof t.born === 'string')) { ST = migrate(t); if (GNREF) gatherRestore(); return 'loaded'; }
  ST = playerProgress() ? legacy('legacy') : blank('town');           // no / corrupt `town` key: a pre-town save keeps playing as a sect disciple
  if (ST.born === 'legacy') save();
  return ST.born;
}
let saveT = 0;
let GNREF = null;           // = GNODES once declared (save() can run before §4b is evaluated)
function save() {
  try {
    if (ST && ST.gn && GNREF) {            // [realms review] gather-node cooldowns survive a reload (no refill-by-reload farm)
      for (const k in ST.gn) delete ST.gn[k];
      const t = XX.time; for (const n of GNREF) if (n.until > t) ST.gn[n.id] = Math.ceil(n.until - t);
    }
    XX.save.set('town', ST);
  } catch (e) { XX.logErr('townLife.save', e); }
}
function gatherRestore() { if (!ST || !ST.gn) return; const t = XX.time; for (const n of GNODES) { const v = +ST.gn[n.id]; n.until = v > 0 ? t + Math.min(120, v) : 0; } }
loadState();

// =====================================================================================================
// 3. economy, bag, gear, buffs
// =====================================================================================================
function coins() { return ST.coins | 0; }
function addCoins(n, why) {
  n = Math.round(+n || 0); if (!n) return coins();
  ST.coins = Math.max(0, coins() + n); save(); XX.emit('coinsChanged', ST.coins, n, why || '');
  return ST.coins;
}
function has(id) { return ST.bag[id] | 0; }
function give(id, n) { n = n == null ? 1 : n | 0; if (!ITEMS[id] || n <= 0) return 0; ST.bag[id] = has(id) + n; save(); XX.emit('bagChanged', id, ST.bag[id]); return ST.bag[id]; }
function take(id, n) { n = n == null ? 1 : n | 0; if (has(id) < n || n <= 0) return false; ST.bag[id] -= n; if (ST.bag[id] <= 0) delete ST.bag[id]; save(); XX.emit('bagChanged', id, has(id)); return true; }
function pay(n) { if (coins() < n) return false; addCoins(-n, 'pay'); return true; }
// gear: 佩刀 (blade) / 衣 (robe) / 副手 (offhand) as flat mods in combat recalc
function gearSlotOf(it) {
  if (!it) return null;
  if (it.kind === 'blade') return 'blade';
  if (it.kind === 'robe') return 'robe';
  if (it.kind === 'gear') return it.slot === 'robe' ? 'robe' : it.slot === 'offhand' ? 'offhand' : 'blade';
  return null;
}
function craftScale(id) {
  const cm = XX.craft && XX.craft.gearMeta ? XX.craft.gearMeta(id) : null;
  const legacyUp = (id === 'eq_wp_01' && ST && ST.up) ? (ST.up.eq_wp_01 | 0) : 0;
  const up = cm ? Math.max(cm.up | 0, legacyUp) : legacyUp;
  const qMult = cm && cm.qualMult ? cm.qualMult : 1;
  const upMult = 1 + up * 0.08;
  return { up, qMult, mult: qMult * upMult, legacyUp };
}
const MODS = {}; let modsDirty = true;
function gearMods() {
  if (!modsDirty) return MODS; modsDirty = false;
  for (const k in MODS) delete MODS[k];
  const slots = [ST.gear.blade, ST.gear.robe, ST.gear.offhand];
  for (const g of slots) {
    if (!g || !ITEMS[g.id]) continue;
    const it = ITEMS[g.id];
    const sc = craftScale(g.id);
    if (it.atk) {
      const baseAtk = it.atk + (g.id === 'eq_wp_01' ? 6 * sc.legacyUp : 0);
      const scale = g.id === 'eq_wp_01' && sc.up === sc.legacyUp ? sc.qMult : sc.mult;
      MODS.physAtkFlat = (MODS.physAtkFlat || 0) + Math.round(baseAtk * scale);
    }
    if (it.spellAtk || it.spellAtkFlat) {
      MODS.spellAtkFlat = (MODS.spellAtkFlat || 0) + Math.round((it.spellAtk || it.spellAtkFlat || 0) * sc.mult);
    }
    if (it.hp) MODS.hpFlat = (MODS.hpFlat || 0) + Math.round(it.hp * sc.mult);
    if (it.pdef) MODS.pdefFlat = (MODS.pdefFlat || 0) + Math.round(it.pdef * sc.mult);
    if (it.crit) MODS.crit = (MODS.crit || 0) + +(it.crit * sc.qMult).toFixed(1);
    if (it.cdr) MODS.cdr = (MODS.cdr || 0) + +(it.cdr * sc.qMult).toFixed(1);
  }
  for (const k in ST.buffs) { const m = BUFFS[k] && BUFFS[k].mods; if (m) for (const q in m) MODS[q] = (MODS[q] || 0) + m[q]; }
  return MODS;
}
function recalc() { modsDirty = true; try { C.recalc && C.recalc(); } catch (e) { XX.logErr('townLife.recalc', e); } }
if (Array.isArray(C.modSources)) C.modSources.push(function townGearMods() { return ST ? gearMods() : null; });
function equip(slot, id) {
  if (slot !== 'blade' && slot !== 'robe' && slot !== 'offhand') return false;
  if (id == null) { ST.gear[slot] = null; save(); recalc(); return true; }
  const it = ITEMS[id]; if (!it || gearSlotOf(it) !== slot || !has(id)) return false;
  ST.gear[slot] = { id, up: id === 'eq_wp_01' ? ST.up.eq_wp_01 | 0 : 0 }; save(); recalc(); XX.emit('equipChanged', 'town.' + slot, id);
  return true;
}
function addBuff(id) { const b = BUFFS[id]; if (!b) return false; ST.buffs[id] = b.dur; save(); recalc(); return true; }
const BUFF_LIST = []; let buffKey = '';
const LUAN_B = { id: 'luan', name: '內息紊亂', ch: '亂', desc: '氣血上限 −10%、內力回復 −50%，不可衝關', t: 0, debuff: true };
const NC_B = { id: 'nichong', name: '靈氣逆衝', ch: '逆', desc: '氣血回復 −50%，不可引氣、衝關', t: 0, debuff: true };
function buffList() {
  let key = ''; for (const k in ST.buffs) key += k + ',';
  if (key !== buffKey) { buffKey = key; BUFF_LIST.length = 0; for (const k in ST.buffs) BUFF_LIST.push({ id: k, name: BUFFS[k].name, ch: BUFFS[k].ch, desc: BUFFS[k].desc, t: 0 }); }
  for (const b of BUFF_LIST) b.t = ST.buffs[b.id] || 0;
  const lu = RLM() ? RLM().luan() : 0, nc = RLM() && RLM().nichong ? RLM().nichong() : 0;   // [realms] 內息紊亂 (breakthrough failure) / 靈氣逆衝 (failed 引氣入體)
  if (lu > 0 || nc > 0) { LUAN_B.t = lu; NC_B.t = nc; return lu > 0 && nc > 0 ? BUFF_LIST.concat(LUAN_B, NC_B) : BUFF_LIST.concat(lu > 0 ? LUAN_B : NC_B); }
  return BUFF_LIST;
}
// carried pills for the quick-pill key (combat asks; see 60-combat.js quickPillInfo)
C.carriedPill = function () {
  let best = null, bv = 0;
  for (const id of ['pill_14', 'pill_12', 'pill_11']) { if (!has(id)) continue; const p = XX.DB && XX.DB.pill && XX.DB.pill[id], f = (p && p.fx) || {}, v = f.heal_hp || 0; if (v > bv) { bv = v; best = id; } }
  return best ? { id: best, name: iname(best), n: has(best) } : null;
};
C.carriedUse = function (id) { if (!take(id)) return false; let ok = false; try { ok = !!(C.usePill && C.usePill(id, true)); } catch (e) { ok = false; } if (!ok) give(id); return ok; };
function useItem(id) {
  const it = ITEMS[id]; if (!it || !has(id)) return '沒有這件東西。';
  if (it.kind === 'pill') {
    if (PL.dead) return '……';
    if (!take(id)) return '';
    let ok = false;
    try { ok = !!(C.usePill && C.usePill(id, true)); } catch (e) { ok = false; }
    if (!ok) {
      // Fallback for crafted cultivation / recovery pills not in combat DB
      const parts = [];
      if (it.healHp) { PL.hp = Math.min(PL.hpMax || PL.hp + it.healHp, (PL.hp || 0) + it.healHp); parts.push('氣血 +' + it.healHp); ok = true; }
      if (it.healMp) { PL.mp = Math.min(PL.mpMax || PL.mp + it.healMp, (PL.mp || 0) + it.healMp); parts.push('內力 +' + it.healMp); ok = true; }
      const xpAmt = it.xp || (id === 'pill_45' ? 280 : id === 'pill_47' ? 180 : id === 'pill_16' ? 90 : 0);
      if (xpAmt > 0) {
        const r = RLM();
        if (r && r.gain) { const tr = r.hasImmortal && r.hasImmortal() && r.state && r.state().focus === 'i' ? 'i' : 'm'; r.gain(xpAmt, tr); }
        parts.push('修為 +' + xpAmt);
        ok = true;
      }
      if (ok) return '服下' + it.name + '（' + parts.join('、') + '）。';
      give(id);
      return '此刻服不下（丹藥尚在調息）。';
    }
    return '服下' + it.name + '。';
  }
  if (it.kind === 'treasure') { const r = RLM(); if (!r) return '……'; const o = r.useTreasure(id); if (o.ok) take(id); return o.msg; }     // [realms] 天材地寶
  if (it.kind === 'brk') return it.desc;
  if (it.calm) { const r = RLM(); if (!r || !(r.luan() > 0 || (r.nichong && r.nichong() > 0))) return '內息平穩，用不著線香。'; take(id); r.clearLuan(); return '線香青煙繚繞，紊亂的內息漸漸平復。'; }
  if (it.auraTool) {
    if (!XX.aura) return '靈氣盤暫不可用。';
    if (it.auraTool === 'compass') { take(id); XX.aura.activateCompass(600); return '開啟尋脈靈氣盤（10 分鐘即時顯示靈氣雷達）。'; }
    if (it.auraTool === 'board') { take(id); XX.aura.revealAllHotspots(); return '催動測靈符，已顯現本輪 5 分鐘靈脈潮汐排行榜！'; }
  }
  if (it.kind === 'use') { take(id); addBuff(it.buff); return '用了' + it.name + '：' + BUFFS[it.buff].name + '（' + BUFFS[it.buff].desc + '）。'; }
  const gSlot = gearSlotOf(it);
  if (gSlot) { equip(gSlot, id); return '換上' + it.name + '。'; }
  return it.desc || '';
}
// sect gate for the skill book: before joining only the four 江湖 factions can be learned
C.learnGate = function (sk) {
  if (!ST || !sk || !sk.id) return null;
  const fc = String(sk.id).slice(0, 2);
  if (fc !== 'jw' && XX.realm && XX.realm.ready && XX.realm.isMortal()) return '凡人只能修練兵器百解';     // [realms] §3.3
  if (ST.sect) return null;
  return MORTAL_FAC[fc] ? null : '入宗可習：拜入雲夢宗後方可修習仙門功法';
};
// [realms] helpers: realm, quest 修為, in-game day, daily stock
const RLM = () => (XX.realm && XX.realm.ready ? XX.realm : null);
const isMortalP = () => { const r = RLM(); return !!(r && r.isMortal()); };
const mLv = () => { const r = RLM(); return r ? r.state().m.lv : 1; };
const mR = () => { const r = RLM(); return r ? r.state().m.r : 1; };
function qxp(n, x, y, z) {                 // town-quest 修為 (src 'quest' — the only source a 凡人 levels on besides 野兔, RC-1)
  const r = RLM(); if (!r || !(n > 0)) return 0;
  const g = r.gain(n, 'quest');
  if (g > 0) floatAt(x != null ? x : P.x, (y != null ? y : P.y) + 2.5, z != null ? z : P.z, '修為 +' + g, '#d9c8ff', .95);
  return g;
}
function newDay() { ST.day = (ST.day | 0) + 1; ST.stock = {}; save(); }
// [realms review R2-F2/F4] paid task hand-ins per giver: 凡人 4, 後天+ 2 per 20-minute window of PLAY time (ST.pt) — an inn sleep
// or a reload no longer resets the cap
const PAY_WIN = 1200;
function payOk(k) {
  const cap = isMortalP() ? 4 : 2, w = ST.paidT[k];
  if (w == null || ST.pt - w >= PAY_WIN) { ST.paidT[k] = ST.pt; ST.paid[k] = 0; }
  const n = ST.paid[k] | 0; if (n >= cap) return false;
  ST.paid[k] = n + 1; return true;
}
const payLeft = k => { const w = ST.paidT[k]; return w == null ? 0 : Math.max(0, PAY_WIN - (ST.pt - w)); };
function stockLeft(id, per) { const v = ST.stock[id]; return v == null ? per : v | 0; }
function useStock(id, per) { ST.stock[id] = stockLeft(id, per) - 1; save(); }

// =====================================================================================================
// 4. world records (lane B's XX.town when ready, else the static layout), quest targets
// =====================================================================================================
const TB = () => { const t = XX.town; return t && t.ready ? t : null; };
const FALL = {};      // fallback interactable records (no bodies)
for (const n of WT.npcs) FALL[n.id] = { id: n.id, name: n.name, title: n.title, site: n.site, x: n.x, z: n.z, yaw: n.yaw, r: 2.4, ambient: !!n.ambient, fallback: true };
for (const p of WT.props) FALL['p:' + p.id] = { id: p.id, name: p.name, kind: p.kind, site: p.site, x: p.x, z: p.z, r: p.r || 1.8, fallback: true };
function npcRec(id) { const t = TB(); let r = null; if (t && t.npc) { try { r = t.npc(id); } catch (e) { r = null; } } return r || FALL[id] || null; }
function propRec(id) { const t = TB(); let r = null; if (t && t.prop) { try { r = t.prop(id); } catch (e) { r = null; } } return r || FALL['p:' + id] || null; }
const npcDef = id => WT.npcs.find(n => n.id === id) || null;
const siteOf = id => WT.sites.find(s => s.id === id) || null;
const tbCall = (fn, a, b, c, d) => { const t = TB(); if (t && typeof t[fn] === 'function') { try { return t[fn](a, b, c, d); } catch (e) { XX.logErr('townLife.town.' + fn, e); } } return undefined; };
const yCache = {};
function groundAt(x, z, key) { if (key && yCache[key] != null) return yCache[key]; let y = 0; try { y = XX.groundY(x, z); } catch (e) { y = 0; } if (!isFinite(y)) y = 0; if (key) yCache[key] = y; return y; }
const TGT = { kind: '', id: '', x: 0, y: 0, z: 0, h: 2.45 };
function targetOf(kind, id) {
  if (kind === 'npc') { const r = npcRec(id); if (!r) return null; TGT.kind = kind; TGT.id = id; TGT.x = r.x; TGT.z = r.z; TGT.y = isFinite(r.y) ? r.y : groundAt(r.x, r.z, 'n:' + id); TGT.h = (r.scale || 1) * 2.35; return TGT; }
  if (kind === 'prop') { const r = propRec(id); if (!r) return null; TGT.kind = kind; TGT.id = id; TGT.x = r.x; TGT.z = r.z; const gy = groundAt(r.x, r.z, 'p:' + id); TGT.y = isFinite(r.y) && Math.abs(r.y - gy) < 1.2 ? r.y : gy; TGT.h = 1.7; return TGT; }
  if (kind === 'pos') { TGT.kind = kind; TGT.id = id || ''; return TGT; }
  return null;
}

// =====================================================================================================
// 4b. [realms] the mortal stage (realms.md §3): 鎮上差事, 兵器百解 lessons, gathering, 野兔 drops, 驅妖艾香
// =====================================================================================================
const flowerCount = () => has('herb') + has('honeysuckle') + has('mint');
function taskReady(T) {
  const a = ST.tasks[T.id]; if (!a) return false;
  if (T.hunt) return (a.have | 0) >= T.hunt;
  for (const k in T.need) if ((k === 'flower' ? flowerCount() : has(k)) < T.need[k]) return false;
  return true;
}
function taskNeedShort(T) { if (T.hunt) return '野兔 ×' + T.hunt; const o = []; for (const k in T.need) o.push((k === 'flower' ? '花草' : iname(k)) + ' ×' + T.need[k]); return o.join('、'); }
function takeTask(id) { const T = TASKS.find(q => q.id === id); if (!T || ST.tasks[id] || ST.taskCd[id] > 0) return false; ST.tasks[id] = { have: 0 }; save(); XX.emit('townTask', id, 'take'); return true; }
function handTask(id) {             // → {ok, text}
  const T = TASKS.find(q => q.id === id); if (!T || !taskReady(T)) return { ok: false, text: '東西還不夠。' };
  if (!T.hunt) for (const k in T.need) {
    if (k !== 'flower') { take(k, T.need[k]); continue; }
    let n = T.need[k];                                         // 花草: 艾草 first, then whichever of 金銀花 / 薄荷 there is more of
    const a = Math.min(n, has('herb')); if (a) { take('herb', a); n -= a; }
    while (n > 0) { const k2 = has('honeysuckle') >= has('mint') ? 'honeysuckle' : 'mint'; if (!take(k2, 1)) break; n--; }
  }
  delete ST.tasks[id]; ST.taskCd[id] = 60;
  const r = RLM(), giver = npcRec(T.giver) || P; let xp = 0, capped = false;
  if (r) {
    if (payOk(T.giver)) xp = r.taskXp(T.base); else capped = true;      // RC-6 + review: per-giver cap in a play-time window
  }
  const got = xp ? qxp(xp, giver.x, isFinite(giver.y) ? giver.y : P.y, giver.z) : 0;
  if (T.coins) addCoins(T.coins, 'task');
  if (T.item) give(T.item[0], T.item[1]);
  let extra = '';
  if (T.scrap && r) { const sc = r.state().scrap; if (!sc[T.scrap]) { sc[T.scrap] = 1; r.save(true); give('it_38', 1); extra = '\n「這張殘頁是收貨時夾帶的，像是什麼武功的書頁，送你吧。」（獲得 武林秘籍殘頁）'; } }
  ST.jobsDone = (ST.jobsDone | 0) + 1; save(); XX.emit('townTask', id, 'done');
  const rw = [T.coins ? pr(T.coins) : '', T.item ? iname(T.item[0]) + (T.item[1] > 1 ? ' ×' + T.item[1] : '') : '', got ? '修為 ' + got : ''].filter(Boolean).join('、');
  return { ok: true, text: (capped ? '這陣子的活兒夠了，過些時候（約 ' + Math.ceil(payLeft(T.giver) / 60) + ' 分鐘）再來吧。' : T.done) + '（差事完成' + (rw ? '：' + rw : '') + '）' + extra };
}
function addTaskChoices(d, giver, back) {
  for (const T of TASKS) {
    if (T.giver !== giver) continue;
    if (ST.tasks[T.id]) {
      if (taskReady(T)) d.choices.unshift(ch('交差・' + T.name, () => back(handTask(T.id).text), { pri: true, note: taskNeedText(T) }));
      else d.choices.push(ch('差事・' + T.name + '（進行中）', () => back(T.text + '（' + taskNeedText(T) + '）'), { note: taskNeedText(T) }));
    } else {
      const cd = ST.taskCd[T.id] | 0;
      d.choices.push(ch('接差事・' + T.name, () => { if (!takeTask(T.id)) return back('過一會兒再來吧。'); return back(T.text); }, { note: cd > 0 ? '稍候 ' + cd + ' 息' : taskNeedShort(T), disabled: cd > 0, reason: '剛交過差，稍候再來' }));
    }
  }
}
// ---- 兵器百解 lessons (秦師父, after stage 3, 凡人境三級以上) ----
const LS = { on: -1, n: 0, left: 0, seq: 0 };
const lessonsDone = () => { const r = RLM(); return r ? r.state().lessons | 0 : 0; };
const nextLesson = () => { const b = lessonsDone(); for (let i = 0; i < LESSONS.length; i++) if (!(b & (1 << i))) return i; return -1; };
function startLesson(i) {
  LS.on = i; LS.n = 0; LS.seq = 0; LS.left = LESSONS[i].limit || 0;
  LQE.m = 0; LQE.r = 0;
  if (i === 2) startDrill('dodge');
  toast('兵器百解・' + LESSONS[i].n + '：' + LESSONS[i].text);
}
function lessonProgress(k) {
  if (LS.on < 0) return; const L = LESSONS[LS.on];
  LS.n += k || 1;
  if (LS.n >= L.goal) {
    const i = LS.on, r = RLM(); LS.on = -1;
    if (r) { r.state().lessons = (r.state().lessons | 0) | (1 << i); r.addProf(r.weaponType(), L.prof); r.save(true); }
    qxp(L.xp);
    tbCall('emote', 'qin', 'nod');
    toast('兵器百解・' + L.n + '　習成（熟練 +' + L.prof + '）');
    if (i === 4) toast('秦師父：「兵器百解，你已入門。往後的路，要靠內功了。」');
    XX.emit('townLesson', i);
  }
}
function lessonFail(msg) { if (LS.on < 0) return; const L = LESSONS[LS.on]; LS.on = -1; toast('兵器百解・' + L.n + '：' + (msg || '時辰已過，回秦師父處重來')); }
XX.on('basicHit', (i, list) => {
  if (LS.on === 0) lessonProgress(1);
  else if (LS.on === 1) { if (i === 0) LS.seq = 1; else if (i === LS.seq) LS.seq++; else LS.seq = 0; if (LS.seq >= 3) { LS.seq = 0; lessonProgress(1); } }
});
const LQE = { m: 0, r: 0 };
XX.on('enemyHit', (e, dealt) => {
  if (LS.on !== 3 || !e || !e.hitSk || e.hitSk === 'basic') return;
  if (e.hitSlot === 'melee' && LQE.m < 5) { LQE.m++; lessonProgress(1); } else if (e.hitSlot === 'ranged' && LQE.r < 5) { LQE.r++; lessonProgress(1); }
});
function lessonTick(dt) {
  if (LS.on < 0) return;
  if (LESSONS[LS.on].limit) { LS.left -= dt; if (LS.left <= 0) lessonFail(); }
}
// ---- gathering: 24 nodes (05 props kind 'gather'), drawn as 70 primitive figures; 〔F〕採集 1.2 s; hidden 120 s ----
const GNODES = WT.props.filter(p => p.kind === 'gather').map(p => ({ id: p.id, name: p.name, res: p.res, x: p.x, z: p.z, y: 0, until: 0, fig: null, it: null }));
GNREF = GNODES; if (ST) gatherRestore();
const GA = { node: null, t: 0, x: 0, z: 0 };
const RES_N = { wood: '木材', bamboo: '青竹', herb: '花草' };
function gatherLoot(res, rar) {
  if (res === 'wood') return 'wood';
  if (res === 'bamboo') return 'bamboo';
  const r = Math.random(); return r < Math.min(0.25, .05 * (rar || 1)) ? 'tr_01' : FLOWERS[Math.floor(Math.random() * 3) % 3];
}
function startGather(n) {
  if (GA.node || XX.time < n.until) return;
  if (XX.state !== 'play' || PL.dead) return;
  GA.node = n; GA.t = 0; GA.x = P.x; GA.z = P.z;
  const wg = XX.worldGather, dur = wg && wg.gatherTime ? wg.gatherTime(1.2) : 1.2;
  GA.dur = dur;
  try { XX.ui.prompt && XX.ui.prompt('採集中……（' + dur.toFixed(1) + 's）', false); } catch (e) { /* hud */ }
}
function gatherTick(dt) {
  if (!GA.node) return;
  const n = GA.node;
  if (XX.state !== 'play' || PL.dead || hyp(P.x - GA.x, P.z - GA.z) > .6) { GA.node = null; promptOff(); if (XX.state === 'play') toast('採集中斷'); return; }
  GA.t += dt; if (GA.t < (GA.dur || 1.2)) return;
  GA.node = null; promptOff();
  const wg = XX.worldGather;
  const q = wg && wg.rollQuality ? wg.rollQuality() : null;
  const rar = wg && wg.rarityMult ? wg.rarityMult() : 1;
  const id = gatherLoot(n.res, rar);
  let k = wg && wg.rollQty ? wg.rollQty(1) : (Math.random() < .2 ? 2 : 1);
  if (q && q.tier === 3) k += 1;
  give(id, k);
  const cdSec = wg && wg.cdTime ? wg.cdTime(120) : 120;
  n.until = XX.time + cdSec; save(); if (n.fig) n.fig.hide = true; if (n.it) n.it.off = true;
  const gInfo = wg && wg.addXp ? wg.addXp(16, 'node', { quality: q, node: n }) : null;
  const qb = wg && wg.applyQualityBonus && q ? wg.applyQualityBonus(q, 10, n.x, n.y + 1.2, n.z) : null;
  const nm = (q ? q.prefix : '') + iname(id);
  floatAt(n.x, n.y + 1.4, n.z, nm + (k > 1 ? ' ×' + k : ''), q && q.tier > 0 ? q.color : '#cfe8c0', .9);
  toast('採得 ' + nm + ' ×' + k + (gInfo ? '（採集 +' + gInfo.gain + '）' : '') + (qb && qb.bonusXp ? '・' + q.label + '加成修為+' + qb.bonusXp : ''));
  XX.emit('gather', n.res, id, k);
}
function gatherInit() {
  const ES = XX.enemySys, pfx = XX.playerFx;
  for (const n of GNODES) {
    n.y = groundAt(n.x, n.z, 'g:' + n.id);
    if (!n.fig && ES && ES.figure && ES.figures) {
      const h = (n.id.charCodeAt(n.id.length - 1) * 2.399) % 6.283;
      n.fig = ES.figure({ T: { model: 'g' + n.res, hover: 0, far: 45 }, x: n.x, y: n.y, z: n.z, yaw: h, r: n.res === 'bamboo' ? .55 : .5, h: n.res === 'bamboo' ? 2.2 : .6, frozen: false, gather: n.id });
      ES.figures.push(n.fig);
    }
    if (!n.it && pfx && pfx.addInteractable) {
      n.it = { id: n.id, x: n.x, y: n.y, z: n.z, r: 2.1, off: false, label: () => '採集・' + n.name + '（' + RES_N[n.res] + '）', onInteract: () => startGather(n) };
      pfx.addInteractable(n.it);
    }
  }
}
function gatherSync() { const t = XX.time; for (const n of GNODES) { const off = t < n.until; if (n.fig) n.fig.hide = off; if (n.it) n.it.off = off || !!GA.node; } }
// ---- 林口 crate with 驅妖艾香 (§3.5, RC-4) ----
const MOXA = { on: false, t: 0, x: 0, z: 0, flee: 0 };
const crateSuppress = () => !!(ST && ST.main === 5 && !ST.flags.crate && isMortalP());
function lightMoxa() {
  if (MOXA.on || !has('moxa')) return;
  MOXA.on = true; MOXA.t = 0; MOXA.x = P.x; MOXA.z = P.z;
  try { XX.ui.prompt && XX.ui.prompt('點燃艾香……', false); } catch (e) { /* hud */ }
}
function moxaTick(dt) {
  if (MOXA.flee > 0) {
    MOXA.flee -= dt;
    if (MOXA.flee <= 0) { for (const e of CM) if (e.alive && XX.enemySys && XX.enemySys.remove) { try { XX.enemySys.remove(e); } catch (er) { /* enemies */ } } CM.length = 0; }
  }
  if (!MOXA.on) return;
  if (XX.state !== 'play' || PL.dead || hyp(P.x - MOXA.x, P.z - MOXA.z) > .8) { MOXA.on = false; promptOff(); if (XX.state === 'play') toast('艾香沒點著，再試一次'); return; }   // RC-4: guards nearby do not cancel it
  MOXA.t += dt; if (MOXA.t < 2) return;
  MOXA.on = false; promptOff();
  take('moxa', 1); ST.flags.moxaLit = 1; save(); syncProps();
  try { const F = XX.fx; if (F) { F.pillar && F.pillar({ x: CRATE.x, y: groundAt(CRATE.x, CRATE.z, 'p:crate'), z: CRATE.z, r: 2.4, taper: 1.6, h: 5, style: 1, element: 'wood', dur: 6, a: .45 }); F.ring && F.ring({ x: CRATE.x, y: groundAt(CRATE.x, CRATE.z, 'p:crate') + .2, z: CRATE.z, r: 9, element: 'wood', dur: 1.6, a: .6 }); } } catch (e) { /* fx */ }
  for (const e of CM) if (e.alive) {                                 // the guards turn passive, flee 15 m and are gone after 6 s
    e.passive = true; e.aggro = false; const a = Math.atan2(e.x - CRATE.x, e.z - CRATE.z), tx = CRATE.x + Math.sin(a) * 17, tz = CRATE.z + Math.cos(a) * 17;
    e.hx = tx; e.hz = tz; e.state = 'return'; e.stT = 0; e.cur = null;
  }
  MOXA.flee = 6;
  toast('艾煙裊裊升起，竹靈嘶叫著退入竹林深處。'); toast('竹靈已退，去取回貨箱。');
}
// RC-4: while a 凡人 fetches the crate, 林口 has no ambient spawns and no monster within 40 m of the crate
function crateClean() {
  const ES = XX.enemySys; if (!ES || !ES.list) return;
  const L = ES.list;
  for (let i = L.length - 1; i >= 0; i--) { const e = L[i]; if (!e || e.townCrate || e.mundane || e.boss) continue; if (e.zone === 'forestEdge' || hyp(e.x - CRATE.x, e.z - CRATE.z) < 40) { try { ES.remove(e); } catch (er) { /* enemies */ } } }
}
// =====================================================================================================
// 5. quest 「拜入雲夢」 + jobs tracker
// =====================================================================================================
const Q = { stage: 0, title: '', text: '', target: null, hidden: true, progress: null, kind: 'main' };
function dojoCount() { return (ST.dojo & 1 ? 1 : 0) + (ST.dojo & 2 ? 1 : 0) + (ST.dojo & 4 ? 1 : 0); }
function quest() {
  const m = ST.main | 0;
  Q.stage = m; Q.hidden = false; Q.progress = null; Q.kind = 'main';
  if (m < 9) {
    const d = MAIN[m]; Q.title = '拜入雲夢・' + d.t; Q.text = d.x; Q.target = targetOf(d.k, d.id);
    if (m === 3) { Q.progress = [dojoCount(), 3]; Q.text = '在青竹武館練成 普攻／閃避／武技（' + dojoCount() + '/3）'; const nx = !(ST.dojo & 1) ? '普攻三連' : !(ST.dojo & 2) ? '閃避' : '武技'; Q.text += '　下一式：' + nx; }
    if (m === 5) {
      const k = Math.min(3, ST.flags.crateKills | 0);
      if (ST.flags.moxaLit || k >= 3) Q.text = '竹靈已退，取回貨箱';
      else if (has('moxa')) Q.text = '出鎮西柵門，到林口竹叢點起驅妖艾香，取回貨箱';        // [realms] §3.5
      else { Q.progress = [k, 3]; Q.text = '出鎮西柵門，到林口竹叢擊退竹靈（' + k + '/3），取回貨箱'; }
    }
    if (m === 7) {      // [realms] 「薦書」 sub-steps (realms.md §3.5) — XX.realm.questStep()
      const r = RLM(), qs = r && r.questStep ? r.questStep() : null;
      if (qs) {
        Q.title = '拜入雲夢・' + qs.title; Q.text = qs.text; Q.progress = qs.progress;
        if (qs.sub === 'b') { const n = Math.min(3, has('it_38')); Q.progress = [n, 3]; Q.text = n >= 3 ? '殘頁已齊，交給青竹武館秦師父' : '集齊武林秘籍殘頁（' + n + '/3），交給青竹武館秦師父（或以天材地寶得內力）'; const src = n >= 3 ? 'qin' : scrapSource(); Q.target = src ? targetOf('npc', src) : null; }
        else if (qs.sub === 'a') { const g = nearestGiver(); Q.target = g ? targetOf('npc', g) : targetOf('prop', 'noticeboard'); }
        else if (qs.sub === 'e') Q.target = targetOf('npc', 'elder');
        else Q.target = null;
      }
    }
    Q.text += taskLines();
    if (m === 8) {      // [XX route] 登仙之路: route sub-stage (forest / camp / climb / plaza)
      const RL = XX.route && XX.route.life; let r = null; try { r = RL && RL.quest ? RL.quest() : null; } catch (e) { r = null; }
      if (r && r.title) { Q.title = r.title; Q.text = r.text; Q.progress = r.progress || null; Q.target = r.k === 'npc' ? targetOf('npc', r.id) : r.k === 'pos' ? (TGT.kind = 'pos', TGT.id = 'route', TGT.x = r.x, TGT.z = r.z, TGT.y = isFinite(r.y) ? r.y : groundAt(r.x, r.z), TGT.h = 3, TGT) : null; }
    }
    try { if (XX.ch1 && XX.ch1.annotateQuest) XX.ch1.annotateQuest(Q, m); } catch (e) { /* ch1 */ }
    return Q;
  }
  const j = ST.job;
  if (j) {
    const J = JOBS.find(q => q.id === j.id); Q.kind = 'job'; Q.title = '鏢局差事・' + (J ? J.name : '');
    if (j.kind === 'deliver') { const n = npcDef(j.target); Q.text = '把包裹交給' + (n ? n.name : '收件人'); Q.target = targetOf('npc', j.target); }
    else if ((j.have | 0) >= j.need) { Q.text = '差事已成，回順水鏢局交差'; Q.target = targetOf('npc', 'awu'); }
    else { Q.progress = [j.have | 0, j.need]; Q.text = (J ? J.text.replace(/。$/, '') : '') + '（' + (j.have | 0) + '/' + j.need + '）'; const z = (W.zones || []).find(q => q.id === (J && J.at)); Q.target = z ? (TGT.kind = 'pos', TGT.id = z.id, TGT.x = z.x, TGT.z = z.z, TGT.y = groundAt(z.x, z.z, 'z:' + z.id), TGT.h = 3, TGT) : null; }
    Q.text += taskLines();
    return Q;
  }
  // [ch1] 第一章第 19–30 回主線（外門 → 內門 → 親傳）
  try {
    const c1 = XX.ch1 && XX.ch1.quest ? XX.ch1.quest() : null;
    if (c1 && c1.title) {
      Q.stage = c1.chapter || 19; Q.kind = 'ch1'; Q.title = c1.title; Q.text = c1.text;
      Q.progress = c1.progress || null; Q.hidden = !!c1.hidden; Q.markerName = c1.markerName || '';
      if (c1.target && isFinite(c1.target.x)) {
        TGT.kind = 'pos'; TGT.id = c1.target.id || 'ch1'; TGT.x = c1.target.x; TGT.z = c1.target.z;
        TGT.y = isFinite(c1.target.y) ? c1.target.y : groundAt(c1.target.x, c1.target.z);
        TGT.h = c1.target.h || 2.6; Q.target = TGT;
      } else Q.target = null;
      const tl = taskLines(); if (tl) { Q.text += tl; Q.hidden = false; }
      return Q;
    }
  } catch (e) { XX.logErr('townLife.ch1Quest', e); }
  Q.title = '拜入雲夢・' + MAIN[9].t; Q.text = MAIN[9].x; Q.target = null; Q.hidden = !!ST.flags.freeHide;
  const tl = taskLines(); if (tl) { Q.text += tl; Q.hidden = false; }
  return Q;
}
// [realms] active 鎮上差事 / 兵器百解 lesson lines under the tracker text
function taskNeedText(T) {
  if (T.hunt) { const a = ST.tasks[T.id]; return '野兔 ' + Math.min(T.hunt, (a && a.have) | 0) + '/' + T.hunt; }
  const o = []; for (const k in T.need) o.push((k === 'flower' ? '花草' : iname(k)) + ' ' + Math.min(T.need[k], k === 'flower' ? flowerCount() : has(k)) + '/' + T.need[k]); return o.join('、');
}
function taskLines() {
  let s = '';
  for (const T of TASKS) if (ST.tasks[T.id]) s += '\n差事・' + T.name + '　' + taskNeedText(T) + (taskReady(T) ? '　✓' : '');
  if (LS.on >= 0) { const L = LESSONS[LS.on]; s += '\n兵器百解・' + L.n + '　' + Math.min(L.goal, LS.n) + '/' + L.goal + (L.limit ? '　' + Math.max(0, Math.ceil(LS.left)) + ' 息' : ''); }
  return s;
}
function nearestGiver() {          // sub-step a: an open task to hand in, else the nearest giver who has one to offer, else the board
  let best = null, bd = 1e9;
  for (const T of TASKS) { if (!ST.tasks[T.id] || !taskReady(T)) continue; const n = npcRec(T.giver); if (!n) continue; const d = hyp(n.x - P.x, n.z - P.z); if (d < bd) { bd = d; best = T.giver; } }
  if (best) return best;
  for (const T of TASKS) { if (ST.tasks[T.id] || (ST.taskCd[T.id] > 0)) continue; const n = npcRec(T.giver); if (!n) continue; const d = hyp(n.x - P.x, n.z - P.z); if (d < bd) { bd = d; best = T.giver; } }
  return best;
}
function scrapSource() { const r = RLM(), sc = r ? r.state().scrap : {}; return !sc.wu ? 'wu' : !sc.ye ? 'ye' : !sc.pawn ? 'qian' : null; }
function setStage(n, quiet) {
  n = clamp(n | 0, 0, 9); const prev = ST.main | 0; if (n === prev) return n;
  ST.main = n; save(); try { syncProps(); } catch (e) { /* records */ } XX.emit('questStage', n, prev);
  if (!quiet && n < 9) toast('主線・' + MAIN[n].t + '：' + MAIN[n].x);
  return n;
}
// map markers (HUD minimap + big map): quest target + heard, unvisited rumour places
const MK = []; let mkT = -1;
function markers() {
  const now = XX.time; if (now - mkT < .25 && mkT >= 0) return MK; mkT = now;
  MK.length = 0;
  const q = quest(); if (q && !q.hidden && q.target) MK.push({ kind: 'quest', x: q.target.x, z: q.target.z, name: q.kind === 'job' ? '差事' : q.kind === 'ch1' ? (q.markerName || '主線') : MAIN[Math.min(q.stage, 8)].t });
  for (const r of RUMORS) if (ST.flags['ru_' + r.id] && !ST.flags['rv_' + r.id]) MK.push({ kind: 'rumor', x: r.x, z: r.z, name: r.name });
  return MK;
}

// =====================================================================================================
// 6. respawn points, start / resume (called by the HUD), sect membership
// =====================================================================================================
function applyRespawn() {
  const s = SPAWNS[ST.respawn] || SECT_SPAWN, ws = W.spawn || (W.spawn = {});
  ws.x = s.x; ws.z = s.z; ws.yaw = s.yaw || 0;
  for (const k of ['y', 'pitch', 'dist']) { if (s[k] != null) ws[k] = s[k]; else delete ws[k]; }
}
function setRespawn(k) { if (!SPAWNS[k]) return false; ST.respawn = k; save(); applyRespawn(); return true; }
function respawnLabel() {
  if (ST.respawn === 'sect') return null;
  if (ST.respawn === 'shrine') return { btn: '回石龕', sb: '氣血歸零……\n土地石龕庇佑，重整旗鼓。' };
  if (ST.respawn === 'camp') return { btn: '回問道坪', sb: '氣血歸零……\n回到天梯腳的問道坪，調息再戰。' };
  return ST.respawn === 'home' ? { btn: '回家', sb: '氣血歸零，魂歸故里……\n回到沈家小院，重整旗鼓。' } : { btn: '回土地廟', sb: '氣血歸零，魂歸故里……\n土地公庇佑，重整旗鼓。' };
}
function setTod(h) { try { if (XX.atmo && XX.atmo.set) { XX.atmo.set({ tod: h }); return; } } catch (e) { /* atmo optional */ } try { XX.debug.setTod(h); } catch (e) { /* engine */ } }
function resetRuntime() { LS.on = -1; GA.node = null; MOXA.on = false; MOXA.flee = 0; for (const n of GNODES) n.until = 0; gatherRestore(); crateClear(); DR.on = null; DR.cue = null; try { if (dojoUp()) C.clearDummies(); } catch (e) { /* combat */ } }
// begin(isNew, {skip}) — the HUD calls this from 開始修行 / 繼續修行 before it places the player.
// Returns {teleport, banner}: teleport → the HUD respawns the player at XX.world.spawn (the chosen start).
function begin(isNew, opt) {
  opt = opt || {}; resetRuntime();
  const RL = XX.route && XX.route.life;
  if (isNew) {
    ST = opt.skip ? legacy('skip') : blank('town'); modsDirty = true; gatherRestore();
    if (opt.skip) { try { if (XX.realm && XX.realm.skipStart) XX.realm.skipStart(); } catch (e) { XX.logErr('townLife.realmSkip', e); } }   // [realms] 後天 1 + 煉氣 1
    applyRespawn(); save(); recalc();
    try { if (RL && RL.begin) RL.begin(true, opt); } catch (e) { XX.logErr('townLife.routeBegin', e); }
    if (opt.skip) return { teleport: false };
    try { if (XX.atmo && XX.atmo.preset) XX.atmo.preset('morning'); } catch (e) { /* atmo */ }
    setTod(7);
    return { teleport: true, banner: ['煙雨鎮', '雲夢山下・凡塵水鄉'] };
  }
  applyRespawn(); recalc();
  try { if (RL && RL.begin) RL.begin(false, opt); } catch (e) { XX.logErr('townLife.routeBegin', e); }
  return { teleport: !ST.sect };
}
function joinSect() {
  if (ST.sect) return false;
  take('letter', has('letter')); take('token', has('token'));
  ST.sect = true; setStage(9, true); ST.respawn = 'sect'; applyRespawn(); ST.flags.freeT = 0; save();
  // [XX route] §5.4: +3 skill points, +50 靈石. [realms STEP 5] flight is NOT unlocked here any more (RC-8): it needs 引氣入體
  // (T4, 62). The 入門 rite gives 《雲夢引氣訣》 and one 開脈通玄靈丹 (§6.1, §7.4).
  try { PL.skillPts = (PL.skillPts | 0) + 3; if (C.addStones) C.addStones(50); else PL.stones = (PL.stones | 0) + 50; if (C.save) C.save(); } catch (e) { XX.logErr('townLife.join', e); }
  const rl = RLM(), imm = !!(rl && rl.hasImmortal());
  XX.flags.flight = imm;
  give('q_outer_badge', 1);
  if (!imm) { give('pill_04', 1); try { if (rl) rl.learnXinfa('yinqi'); } catch (e) { XX.logErr('townLife.realmJoin', e); } }
  try { XX.ui.banner('拜入雲夢宗', '自此踏上仙途', 'gold'); } catch (e) { /* hud */ }
  XX.emit('joinSect');
  if (!imm) { setTimeout(() => toast('長老授你《雲夢引氣訣》、外門木質腰牌，並賜開脈通玄靈丹一枚'), 2600); setTimeout(() => toast('大殿東側有洗靈池——可在角色面板（B）・境界引氣入體'), 5400); }
  else setTimeout(() => toast('御劍：空中再按 Space 御劍飛行'), 2600);
  try { XX.save.flush(); } catch (e) { /* storage */ }
  return true;
}

// =====================================================================================================
// 7. dojo: posts → immortal 木人樁 near the dojo; drills with the real controls (basic combo, dodge cue, skill)
// =====================================================================================================
const POSTS = WT.props.filter(p => p.kind === 'dummyPost').map(p => ({ x: p.x, z: p.z, yaw: p.yaw != null ? p.yaw : -Math.PI / 2 }));
const DOJO = siteOf('dojo') || { x: -12, z: -290 };
const YARD = POSTS.length ? { x: POSTS.reduce((a, p) => a + p.x, 0) / POSTS.length, z: POSTS.reduce((a, p) => a + p.z, 0) / POSTS.length } : DOJO;
const DR = { on: null, seq: 0, ok: 0, cue: null, wait: 0, ring: null, rangedNote: false };
const dojoUp = () => { const l = C.dummyList ? C.dummyList() : null; return !!(l && l.length && l[0].keep); };
function dojoTick() {
  if (!C.dummies || !POSTS.length) return;
  // [L3] the posts exist only around the yard (spawn within 14 m of the posts' centre, gone beyond 19 m): elsewhere in
  // town (home, hall, smithy, shop, tea house…) they were lock / hint targets through the walls
  const d = hyp(P.x - YARD.x, P.z - YARD.z), l = C.dummyList ? C.dummyList() : [];
  if (d < 14 && !l.length) C.dummies(POSTS.length, { at: POSTS, immortal: true, keep: true, lv: Math.max(1, PL.lv | 0), hp: 1600, name: '木人樁' });
  else if (d > 19 && dojoUp()) C.clearDummies();
}
const isPost = e => !!(e && e.dummy && e.keep);
function drillDone(kind) {
  const bit = kind === 'basic' ? 1 : kind === 'dodge' ? 2 : 4, nm = kind === 'basic' ? '普攻三連' : kind === 'dodge' ? '閃避' : '武技';
  if (DR.on === kind) { DR.on = null; DR.cue = null; promptOff(); }
  const fresh = !(ST.dojo & bit); ST.dojo |= bit; save();
  if (fresh) qxp(20);                                  // [realms] s3: 20 per drill
  const r = npcRec('qin'); if (r) floatAt(P.x, P.y + 2.4, P.z, fresh ? '練成・' + nm : '再練・' + nm, '#ecd391', 1);
  toast((fresh ? '練成「' : '又練了一回「') + nm + '」' + (ST.main === 3 ? '（' + dojoCount() + '/3）' : ''));
  tbCall('emote', 'qin', 'nod');
  if (ST.main === 3 && ST.dojo === 7) {
    addCoins(10, 'dojo'); setStage(4, true);
    toast('秦師父：「拳腳不過是門檻。真到了竹林裡，妖物可不像木人樁會站著挨打。」');
    toast('主線・' + MAIN[4].t + '：' + MAIN[4].x + '（獲得 10 文）');
  }
}
function promptOff() { try { XX.ui.prompt && XX.ui.prompt(''); } catch (e) { /* hud */ } }
const keyLbl = a => { const v = XX.keyMap[a], c = Array.isArray(v) ? v[0] : v; return String(c || '').replace(/^Key|^Digit/, ''); };
function startDrill(kind) {
  DR.on = kind; DR.seq = 0; DR.ok = 0; DR.cue = null; DR.wait = 1.4;
  tbCall('face', 'qin', P.x, P.z, 6);
  if (kind === 'basic') toast('對木人樁打出完整的普攻三連（' + (document.body.classList.contains('touch') ? '攻' : '左鍵／' + keyLbl('attack')) + '）');
  else if (kind === 'dodge') toast('秦師父舉杖時，看準時機按 ' + keyLbl('dodge') + ' 閃避（三次）');
  else toast('以近戰技 ' + keyLbl('melee') + ' 擊中木人樁' + '（遠程技 ' + keyLbl('ranged') + ' 亦可一試）');
}
function drillTick(dt) {
  if (!DR.on) return;
  if (hyp(P.x - DOJO.x, P.z - DOJO.z) > 22 || XX.state === 'dead') { if (DR.on === 'dodge') promptOff(); DR.on = null; DR.cue = null; toast('離開了武館，練習中斷。'); return; }
  if (DR.on !== 'dodge' || XX.state !== 'play') return;
  if (!DR.cue) {
    DR.wait -= dt; if (DR.wait > 0) return;
    DR.cue = { t: 0 }; tbCall('setAnim', 'qin', 'swing'); tbCall('face', 'qin', P.x, P.z, 3);
    try { DR.ring = XX.fx && XX.fx.telegraph ? XX.fx.telegraph({ shape: 'circle', x: P.x, z: P.z, y: P.y, r: 1.5, dur: .9 }) : null; } catch (e) { DR.ring = null; }
    try { XX.ui.prompt && XX.ui.prompt('閃避！', keyLbl('dodge')); } catch (e) { /* hud */ }
    return;
  }
  DR.cue.t += dt;
  if (DR.cue.t > .9) { floatAt(P.x, P.y + 2.1, P.z, '被木杖掃中', '#ff9c88', .9); try { HIT.shake = Math.max(HIT.shake || 0, .15); } catch (e) { /* engine */ } DR.cue = null; DR.wait = 1.5; promptOff(); tbCall('setAnim', 'qin', 'idle'); }
}
XX.on('dodge', () => {
  if (DR.on !== 'dodge' || !DR.cue) return;
  const t = DR.cue.t; DR.cue = null; DR.wait = 1.3; promptOff(); tbCall('setAnim', 'qin', 'idle');
  try { DR.ring && DR.ring.cancel && DR.ring.cancel(); } catch (e) { /* fx */ }
  const need = LS.on === 2 ? 5 : 3;
  if (t >= .25 && t <= .9) {
    DR.ok++; floatAt(P.x, P.y + 2.2, P.z, '好！（' + DR.ok + '/' + need + '）', '#ecd391', 1);
    if (LS.on === 2) { lessonProgress(1); if (DR.ok >= need) { DR.on = null; DR.cue = null; promptOff(); } }     // [realms] lesson 3 身法
    else if (DR.ok >= 3) drillDone('dodge');
  }
  else floatAt(P.x, P.y + 2.1, P.z, '太早了', '#cfd8e8', .9);
});
const wantDrill = (kind, bit) => DR.on === kind || (ST.main === 3 && !(ST.dojo & bit));
XX.on('basicHit', (i, list) => {
  if (!wantDrill('basic', 1) || !list || !list.some(isPost)) return;
  if (i === 0) DR.seq = 1; else if (i === DR.seq) DR.seq++; else DR.seq = 0;
  if (DR.seq >= 3) { DR.seq = 0; drillDone('basic'); }
});
XX.on('enemyHit', (e) => {
  const slot = e && e.hitSlot, skid = e && e.hitSk;
  if (!isPost(e) || !skid || skid === 'basic') return;
  if (slot === 'melee' && wantDrill('skill', 4)) drillDone('skill');
  else if (slot === 'ranged' && (DR.on === 'skill' || ST.main === 3) && !DR.rangedNote) { DR.rangedNote = true; toast('秦師父：「遠程技也使得有模有樣。」'); }
});

// =====================================================================================================
// 8. s5 bamboo crate: three Lv 1 竹靈 guard it; kills counted; respawn on the next approach after a death
// =====================================================================================================
const CRATE = WT.props.find(p => p.id === 'crate') || { x: -90, z: -153 };
const CM = [];
function crateClear() { for (const e of CM) { if (e.alive && XX.enemySys && XX.enemySys.remove) { try { XX.enemySys.remove(e); } catch (er) { /* enemies */ } } } CM.length = 0; }
function crateTick() {
  if (ST.main !== 5 || ST.flags.crate) { if (CM.length && !(MOXA.flee > 0)) crateClear(); return; }
  if (crateSuppress() && hyp(P.x - CRATE.x, P.z - CRATE.z) < 130) crateClean();        // [realms] RC-4
  if (ST.flags.moxaLit) return;
  const k = ST.flags.crateKills | 0; if (k >= 3) return;
  let alive = 0; for (const e of CM) if (e.alive) alive++;
  if (alive || PL.dead) return;
  const d = hyp(P.x - CRATE.x, P.z - CRATE.z); if (d > 30) return;
  if (!XX.enemySys || !XX.enemySys.spawn) return;
  CM.length = 0;
  for (let i = 0; i < 3 - k; i++) {
    const a = 2.1 * i + .6, r = 4.5 + i * .6, x = CRATE.x + Math.sin(a) * r, z = CRATE.z + Math.cos(a) * r;
    let e = null; try { e = XX.enemySys.spawn('zhuling', x, z, { lv: 1, yaw: Math.atan2(P.x - x, P.z - z), passive: isMortalP() }); } catch (er) { e = null; }   // [realms] RC-4: passive guards for a 凡人
    if (e) { e.townCrate = true; CM.push(e); }
  }
  if (CM.length) toast(isMortalP() ? '竹靈從竹影裡探出頭來，嘶嘶作響——點起艾香吧。' : '竹靈從竹影裡竄了出來！');
}
if (XX.enemySys && XX.enemySys.zonePop && XX.enemySys.zonePop.forestEdge) XX.enemySys.zonePop.forestEdge.suppress = crateSuppress;   // [realms] RC-4
XX.on('playerDead', () => { if (LS.on >= 0) lessonFail('倒下了，回秦師父處重來'); GA.node = null; MOXA.on = false; if (CM.length) { crateClear(); if (ST.main === 5 && (ST.flags.crateKills | 0) < 3) { ST.flags.crateKills = 0; save(); } } if (DR.on) { DR.on = null; DR.cue = null; promptOff(); } });

// =====================================================================================================
// 9. kills: copper, materials, hunt jobs, crate guards
// =====================================================================================================
XX.on('enemyKilled', e => {
  if (!e || e.dummy) return;
  if (e.mundane) {                                                       // [realms] 野兔: no copper; 兔皮 / 兔肉; 野兔擾田 + lesson 5 counts
    const r = Math.random(), y = (e.y || 0) + .9;
    if (r < .3) { give('harePelt', 1); floatAt(e.x, y + .5, e.z, iname('harePelt'), '#cfe8c0', .8); } else if (r < .6) { give('hareMeat', 1); floatAt(e.x, y + .5, e.z, iname('hareMeat'), '#cfe8c0', .8); }
    const a = ST.tasks.r_hare; if (a && (a.have | 0) < 5) { a.have = (a.have | 0) + 1; save(); toast('野兔擾田（' + a.have + '/5）' + (a.have >= 5 ? '　回去找許大娘' : '')); }
    if (LS.on === 4) lessonProgress(1);
    return;
  }
  if (e.townCrate && ST.main === 5) { ST.flags.crateKills = Math.min(3, (ST.flags.crateKills | 0) + 1); save(); if (ST.flags.crateKills >= 3) toast('竹靈已退，去取回貨箱。'); syncProps(); }
  const z = (e.zone && (W.zones || []).find(q => q.id === e.zone)) || (XX.zoneAt ? XX.zoneAt(e.x, e.z) : null);
  const low = !!(z && z.lv && (z.lv[1] <= 6.5 || FOREST_Z[z.id]) && !z.safe);     // [XX route] all of 青冥林 (incl. 古林深處 / 虎嘯岩) pays copper
  if (low && !e.summon) {
    const c = e.boss ? 60 : 1 + Math.floor(Math.random() * 4) + (e.elite ? 10 : 0); addCoins(c, 'kill');
    floatAt(e.x, (e.y || 0) + (e.h || 1.6) * .6 + .9, e.z, '銅錢 +' + c, '#f3d58a', .8);
    const fz = !!FOREST_Z[e.zone || (z && z.id)], sure = DROP_SURE[e.type];
    if (fz && !sure && Math.random() < .15) { give('herb', 1); floatAt(e.x, (e.y || 0) + (e.h || 1.6) * .6 + 1.8, e.z, iname('herb'), '#cfe8c0', .8); }
    const drop = DROPS[e.type]; if (drop && Math.random() < (sure ? 1 : fz ? .25 : .35)) { give(drop, 1); floatAt(e.x, (e.y || 0) + (e.h || 1.6) * .6 + 1.35, e.z, iname(drop), '#cfe8c0', .8); }
  }
  realmDrops(e, z);
  const j = ST.job; if (j && j.kind === 'hunt' && (j.have | 0) < j.need) {
    const J = JOBS.find(q => q.id === j.id); if (!J) return;
    let ok = J.elite ? (e.elite && low) : e.type === J.type; if (ok && J.zone) ok = (e.zone || (z && z.id)) === J.zone;
    if (ok) { j.have = (j.have | 0) + 1; save(); XX.emit('townJob', j); toast(J.name + '（' + Math.min(j.have, j.need) + '/' + j.need + '）' + (j.have >= j.need ? '　回鏢局交差' : '')); }
  }
});

// [realms STEP 4] breakthrough pills / 天材地寶 from kills (realms.md §7.4); first-kill flags live in `realm.flags`
function realmDrops(e, z) {
  const r = RLM(); if (!r || e.summon) return;
  const fl = r.state().flags, zid = e.zone || (z && z.id) || '', y = (e.y || 0) + (e.h || 1.6) * .6 + 2.2;
  const drop = (id, msg) => { if (!give(id, 1)) return; floatAt(e.x, y, e.z, iname(id), '#e6d2ff', 1); toast(msg || '獲得 ' + iname(id)); };
  if (e.type === 'shanjun' && !fl.fk_shanjun) { fl.fk_shanjun = 1; r.save(true); drop('pill_02'); drop('tr_03r', '獲得 先天無漏花（生）——需入丹煉化'); }
  if (e.type === 'canjian' && !fl.fk_canjian) { fl.fk_canjian = 1; r.save(true); drop('pill_03'); }
  if (e.type === 'hanjiao' && e.elite && Math.random() < .08) drop('pill_03');
  if (e.elite && (zid === 'north' || zid === 'coldPool') && Math.random() < .04) drop('pill_04');
  if (e.type === 'gumu' && Math.random() < .08) drop('tr_02');
  if (e.type === 'bingpo' && e.elite && Math.random() < .1) drop('tr_04');
}

// =====================================================================================================
// 10. dialogs (content). Each builder returns a dialog object for XX.ui.talk (80-hud.js renders it).
// =====================================================================================================
const pr = n => n + ' 文';
function base(id, text) {
  const n = npcDef(id) || {};
  return { id, seal: SEAL[id] || (n.name || '　')[0], name: n.name || id, title: n.title || '', text, coins: coins(), choices: [] };
}
const leave = (label) => ({ label: label || '離開', leave: true, act: () => null });
function ch(label, act, o) { return Object.assign({ label, act }, o || {}); }
function buyCh(id, price, after, o) {
  const it = ITEMS[id] || {}, poor = coins() < price;
  return ch('買' + (it.name || iname(id)), () => { if (!pay(price)) return after('銅錢不夠。'); give(id, 1); return after('買下' + (it.name || iname(id)) + '。'); }, Object.assign({ note: pr(price) + (has(id) ? '　有 ' + has(id) : ''), disabled: poor, reason: poor ? '銅錢不足（需 ' + price + ' 文）' : '' }, o || {}));
}
function sellCols(id, after, filter) {
  const items = [];
  for (const k in ST.bag) {
    const it = ITEMS[k]; if (!it || !it.sell || (filter && !filter(k, it))) continue;
    if (ST.gear.blade && ST.gear.blade.id === k && has(k) <= 1) continue;
    items.push(ch('賣' + it.name, () => { if (!take(k)) return after('沒有了。'); addCoins(it.sell, 'sell'); return after('賣了' + it.name + '，得 ' + it.sell + ' 文。'); }, { note: '+' + pr(it.sell), small: '×' + has(k) }));
  }
  return items;
}
function deliverCh(id, after) {
  const j = ST.job; if (!j || j.kind !== 'deliver' || j.target !== id || !has('parcel')) return null;
  return ch('交付鏢局包裹', () => { take('parcel', has('parcel')); const J = JOBS.find(q => q.id === j.id), rw = J ? J.reward : 12; ST.job = null; ST.jobsDone = (ST.jobsDone | 0) + 1; addCoins(rw, 'job'); save(); XX.emit('townJob', null); const g = boardXp(); return after('「辛苦了，鏢局果然靠得住。」（差事完成，得 ' + rw + ' 文' + (g ? '、修為 ' + g : '') + '）'); }, { pri: true });
}
function boardXp() {                         // [realms] 鏢局 deliveries count as a town task (base 26; RC-6 cap 2/day after 凡人)
  const r = RLM(); if (!r) return 0;
  if (!payOk('board')) return 0; save();
  return qxp(r.taskXp(26));
}
function restCh(price, after, label) {
  const poor = price > 0 && coins() < price;
  return ch(label || '歇息', () => {
    if (price > 0 && !pay(price)) return after('銅錢不夠。');
    try { C.healPlayer && C.healPlayer(PL.hpMax, true); C.restoreMp && C.restoreMp(PL.mpMax); } catch (e) { /* combat */ }
    PL.hp = PL.hpMax; PL.mp = PL.mpMax;
    if (price > 0) {   // inn: the time jumps to the next 08:00 or 18:00
      let tod = 12; try { tod = S.tod; } catch (e) { tod = 12; }
      if (!(tod >= 8 && tod < 18)) newDay();       // [realms] sleeping to the morning starts a new in-game day (daily stock / RC-6)
      const toDusk = tod >= 8 && tod < 18, fn = () => { try { if (XX.atmo && XX.atmo.preset) XX.atmo.preset(toDusk ? 'dusk' : 'morning'); } catch (e) { /* atmo */ } setTod(toDusk ? 18 : 8); };
      if (XX.ui.fade) XX.ui.fade(1100, fn); else fn();
      return after('一覺睡到' + (toDusk ? '黃昏' : '天明') + '，氣血與內力都回滿了。');
    }
    if (XX.ui.fade) XX.ui.fade(800);
    return after('在家裡歇了一會兒，氣血與內力都回滿了。');
  }, { note: price > 0 ? pr(price) : '免費', disabled: poor, reason: poor ? '銅錢不足（需 ' + price + ' 文）' : '' });
}
function saveCh(after) { return ch('存檔', () => { doSave(); return after('「客官的行跡，小店記下了。」（已存檔）'); }); }
function doSave() { try { C.save && C.save(); save(); if (!P.air && !P.fly && !P.swim) XX.save.set('pos', { x: +P.x.toFixed(2), y: +P.y.toFixed(2), z: +P.z.toFixed(2), yaw: +P.yaw.toFixed(3), cy: +S.cam.yaw.toFixed(3) }); XX.save.flush(); } catch (e) { XX.logErr('townLife.saveNow', e); } toast('已記下行跡'); }
function ferryCh(to, after) {
  const poor = coins() < PRICE.ferry;
  return ch(to === 'south' ? '搭渡船往南渡口' : '搭渡船往北碼頭', () => { if (!ferry(to)) return after('銅錢不夠，坐不了船。'); return null; }, { note: pr(PRICE.ferry), disabled: poor, reason: poor ? '銅錢不足（需 2 文）' : '' });
}
const LAND = { north: { x: 8, z: -214.5, yaw: Math.PI / 2 }, south: { x: 12.5, z: -346.5, yaw: Math.PI / 2 } };   // quay ground beside each pier (y 1.6)
const RIDE = { on: false, t: 0 };            // [L2] one crossing at a time (the fade takes 1.3 s; the pier prompt stays off)
function ferry(to, o) {
  if (RIDE.on && performance.now() - RIDE.t > 6000) RIDE.on = false;      // safety: a lost fade callback never locks the ferry
  const L = LAND[to]; if (!L || RIDE.on || !pay(PRICE.ferry)) return false;
  RIDE.on = true; RIDE.t = performance.now(); try { syncProps(); } catch (e) { /* records */ }
  const go = () => { try { XX.teleport(L.x, L.z, L.yaw); S.cam.yaw = L.yaw; XX.cam && XX.cam.snap && XX.cam.snap(); } catch (e) { XX.logErr('townLife.ferry', e); } RIDE.on = false; try { syncProps(); } catch (e) { /* records */ } };
  tbCall('ferryRide', to === 'south' ? 'north' : 'south', to, () => {});
  if (o && o.instant) go(); else if (XX.ui.fade) XX.ui.fade(1300, go); else go();
  toast(to === 'south' ? '船行水上，不多時便到了南渡口。' : '船行水上，不多時便到了北碼頭。');
  return true;
}
const visit = id => { if (!ST.flags['t_' + id]) { ST.flags['t_' + id] = 1; save(); } };
const D = {
  shenShen(msg) {
    const m = ST.main, d = base('shenShen');
    d.text = msg || (m === 0 ? '醒啦？族長一早差人來喚你，說是山上的仙門要開山收徒了。先去柴房把行囊帶上。'
      : m === 1 ? '行囊在柴房裡，木劍、藥和那塊舊鐵料都帶上。'
        : m < 8 ? '族長交代的事要辦妥。累了就回家歇歇，嬸給你留著熱粥。'
          : m === 8 ? '薦書收好了？去吧，別回頭，山上的路陡。'
            : '仙師回來啦！快坐，嬸去燒水。');
    if (m === 0) setStage(1);
    d.choices.push(restCh(0, t => D.shenShen(t), '在家歇息'));
    return d;
  },
  elder(msg) {
    const m = ST.main, d = base('elder');
    const rr = RLM(), houtian = !rr || rr.state().m.r >= 1 || !!rr.state().i;     // [realms] §3.5: the 薦書 needs 後天境
    d.text = msg || (m < 2 ? '先回家把行囊帶上，再來見我。'
      : m === 2 ? '雲夢宗六十年一開山門，凡有靈根者皆可登階求道。你自小筋骨不凡……可仙途凶險。先到青竹武館隨秦師父練熟拳腳，再替鎮上辦一件事，我便修書一封，薦你上山。'
        : m === 3 ? '武館就在中洲，過小西橋便是。秦師父的話，要聽。'
          : m < 7 ? '鏢局阿武那邊的事，辦妥了再來見我。'
            : m === 7 ? (houtian ? '好，好！內力已成，竹林裡的東西再也奈何不了你。薦書在此。\n舊山道早年崩塌了，得出西柵門，穿過青冥林，到天梯腳的問道坪。那裡有接引弟子，把薦書交給她，再登千級天梯。'
              : '林中妖物，凡人刀劍傷它不得。你先修出內力，破入後天境，我再修書薦你上山。')
              : m === 8 ? '薦書收好，莫要弄丟了。'
                : '沈家出了個仙師，祖宗面上有光。');
    if (m === 2) { setStage(3); qxp(20); }
    if (m === 7 && houtian) { give('letter', 1); setStage(8, true); toast('獲得「薦書」'); toast('主線・' + MAIN[8].t + '：' + MAIN[8].x); }
    if (m === 7 && !houtian) d.choices.push(ch('請教修行', () => D.elder('鎮上的差事、武館的兵器百解、草坡上的野兔，都是磨練。凡人境十級，根基方穩。內功心法嘛……秦師父見多識廣，你問問他，有沒有殘缺的秘籍可以湊。')));
    d.choices.push(ch('問雲夢宗', () => D.elder('雲夢宗在雲海之上，宗門前有千級天梯，攔路的都是各地來求仙的好手。修仙之人以靈石為貨，與我們凡人用的銅錢不同。入了宗門，可別忘了鎮上的鄉親。')));
    return d;
  },
  qin(msg) {
    const m = ST.main, d = base('qin');
    if (m < 3) { d.text = msg || '木人樁不會還手，先把拳腳打順。……族長還沒見你吧？先去祠堂。'; return d; }
    const done = ST.dojo === 7;
    d.text = msg || (m === 3 && !done ? '木人樁不會還手，先把拳腳打順。普攻三連、閃避、武技，三式都練過一遍，我才放你出去。'
      : '拳腳不過是門檻。真到了竹林裡，妖物可不像木人樁會站著挨打。想再練練，木人樁就在院裡。');
    const lab = (k, bit, n) => (m === 3 ? '練' : '再練一回・') + n + ((ST.dojo & bit) ? '　✓' : '');
    d.choices.push(ch(lab('basic', 1, '普攻三連'), () => { startDrill('basic'); return null; }, { pri: m === 3 && !(ST.dojo & 1) }));
    d.choices.push(ch(lab('dodge', 2, '閃避'), () => { startDrill('dodge'); return null; }, { pri: m === 3 && !!(ST.dojo & 1) && !(ST.dojo & 2) }));
    d.choices.push(ch(lab('skill', 4, '武技'), () => { startDrill('skill'); return null; }, { pri: m === 3 && (ST.dojo & 3) === 3 && !(ST.dojo & 4) }));
    {                                                                    // [realms] 兵器百解 lessons + 吐納心法 from 3 殘頁
      const back = t => D.qin(t), r = RLM(), nl = nextLesson(), lvOk = mLv() >= 3 || mR() >= 1;
      if (r && m >= 4 && nl >= 0) {
        const L = LESSONS[nl], on = LS.on >= 0;
        d.choices.unshift(ch('兵器百解・' + L.n, () => { if (LS.on >= 0) return back('先把手上這一課練完。'); if (!(mLv() >= 3 || mR() >= 1)) return back('根基太淺，先去鎮上做些差事、獵幾隻野兔，到凡人境三級再來。'); startLesson(nl); return null; },
          { pri: lvOk && !on, note: on ? '練習中' : '第 ' + (nl + 1) + '/5 課', disabled: on || !lvOk, reason: on ? '練習中' : '需凡人境三級' }));
      }
      if (r && !r.hasXinfa('tuna') && (has('it_38') > 0 || (ST.main === 7 && mLv() >= 10))) {
        const n = has('it_38'), ok = n >= 3 && (mLv() >= 10 || mR() >= 1);
        d.choices.unshift(ch('呈上秘籍殘頁', () => {
          if (!(has('it_38') >= 3)) return back('三張殘頁缺一不可。鎮上吳貨郎、葉郎中常收些舊貨，當鋪錢朝奉手上也有一張。');
          if (!(mLv() >= 10 || mR() >= 1)) return back('根基未穩，心法練了反傷經脈。到凡人境十級再來。');
          take('it_38', 3); r.learnXinfa('tuna'); toast('習得《吐納心法》'); toast('習得「小周天吐納」');
          return back('三頁拼得上——是《吐納心法》！口訣我替你補全了。\n盤膝打坐〔Z〕，引氣入丹田，積滿十縷，便是你的第一口內力。');
        }, { pri: ok, note: '殘頁 ' + Math.min(3, n) + '/3', disabled: !ok, reason: n < 3 ? '殘頁不足三張' : '需凡人境十級' }));
      }
    }
    d.choices.push(ch('請教心得', () => D.qin('普攻打到第三下最重，收招時可以接武技。敵人蓄勢時地上會有紅光，那時候閃，便是瞬步無傷。')));
    return d;
  },
  awu(msg) {
    const m = ST.main, d = base('awu');
    if (m === 4) { setStage(5); qxp(10); if (!has('moxa') && !ST.flags.moxaLit) { give('moxa', 1); toast('獲得「驅妖艾香」'); } }     // [realms] §3.5
    const mm = ST.main;
    d.text = msg || (mm < 4 ? '鏢局只接正經生意。小兄弟要找差事，先把武館的功夫練熟。'
      : mm === 5 ? '前日吳貨郎出西柵門進林口收山貨，被竹靈驚了，貨箱落在林口竹叢邊。你去把貨箱取回來。\n林口的竹靈刀槍不入，凡人傷它不得。拿這束驅妖艾香去，點起來牠們自會退開。'
        : mm === 6 ? '貨箱交給南渡口的老船夫，他今晚就要裝船。'
          : jobLine());
    if (mm >= 6) addJobChoices(d, t => D.awu(t));
    return d;
  },
  xu(msg) {
    const d = base('xu', msg || '歇一晚再走，客房能養足精神。'), dc = deliverCh('xu', t => D.xu(t)); if (dc) d.choices.push(dc);
    addTaskChoices(d, 'xu', t => D.xu(t));
    if (has('hareMeat') >= 3) d.choices.push(ch('三份兔肉換一桌酒菜', () => { if (!take('hareMeat', 3)) return D.xu('兔肉不夠三份。'); addBuff('food'); return D.xu('紅燒野兔，香！這桌算我的。（酒足飯飽：氣血回復 +30%，十分鐘）'); }, { note: '兔肉 ' + has('hareMeat') + '/3' }));
    d.choices.push(restCh(PRICE.rest, t => D.xu(t), '住店歇息'));
    d.choices.push(ch('來一份酒菜', () => { if (!pay(PRICE.food)) return D.xu('銅錢不夠。'); addBuff('food'); return D.xu('熱騰騰的酒菜下肚，渾身都暖了。（酒足飯飽：氣血回復 +30%，十分鐘）'); }, { note: pr(PRICE.food), disabled: coins() < PRICE.food, reason: '銅錢不足' }));
    d.choices.push(saveCh(t => D.xu(t)));
    return d;
  },
  zhou(msg) {
    const d = base('zhou', msg || '舊鐵料加點銅錢，就能換一把趁手的刀。'), up = ST.up.eq_wp_01 | 0, hasBlade = has('eq_wp_01') > 0;
    if (!hasBlade) {
      const withIron = has('oldIron') > 0, price = withIron ? PRICE.forge : PRICE.forgeNoIron;
      d.choices.push(ch('打一把精鋼快意刀', () => { if (coins() < price) return D.zhou('銅錢不夠。'); if (withIron && !take('oldIron')) return D.zhou('舊鐵料呢？'); pay(price); give('eq_wp_01'); equip('blade', 'eq_wp_01'); return D.zhou('叮叮噹噹一陣，一把精鋼快意刀出爐了。（佩刀・外功 +22，已換上）'); },
        { note: withIron ? '舊鐵料＋' + pr(price) : pr(price), pri: true, disabled: coins() < price, reason: '銅錢不足（需 ' + price + ' 文）' }));
    } else if (up < 3) {
      const price = PRICE.up[up], ok = has('it_25') > 0 && coins() >= price;
      d.choices.push(ch('淬鍊快意刀・+' + (up + 1), () => { if (!(has('it_25') > 0 && coins() >= price)) return D.zhou('需要精鐵淬火石和 ' + price + ' 文。'); take('it_25'); pay(price); ST.up.eq_wp_01 = up + 1; if (ST.gear.blade && ST.gear.blade.id === 'eq_wp_01') ST.gear.blade.up = up + 1; save(); recalc(); return D.zhou('刀身淬了一層青光。（精鋼快意刀 +' + (up + 1) + '，外功再 +6）'); },
        { note: '淬火石＋' + pr(price), disabled: !ok, reason: has('it_25') ? '銅錢不足（需 ' + price + ' 文）' : '需要精鐵淬火石' }));
    }
    addTaskChoices(d, 'zhou', t => D.zhou(t));
    d.choices.push(buyCh('it_25', PRICE.it_25, t => D.zhou(t)));
    d.choices.push(buyCh('it_43', PRICE.it_43, t => D.zhou(t)));
    if (XX.craft && XX.craft.open) d.choices.push(ch('借用鍛爐（煉器／淬鍊）', () => { try { XX.ui.talkClose && XX.ui.talkClose(); } catch (e) { /* */ } XX.craft.open('forging'); return null; }, { pri: true, note: '快捷鍵 L' }));
    if (hasBlade && !(ST.gear.blade && ST.gear.blade.id === 'eq_wp_01')) d.choices.push(ch('佩上快意刀', () => { equip('blade', 'eq_wp_01'); return D.zhou('刀已上身。'); }));
    return d;
  },
  ye(msg) {
    const d = base('ye', msg || '金創散能應急，聚氣散也有備貨。'), dc = deliverCh('ye', t => D.ye(t)); if (dc) d.choices.push(dc);
    const ft = ST.flags.freeHealT, hurt = PL.hp < PL.hpMax * .3, freeOk = hurt && (ft == null || XX.time - ft > 600 || XX.time < ft);   // 懸壺濟世: once per 10 min (XX.time restarts per session)
    if (hurt) d.choices.push(ch('懸壺濟世（免費救治）', () => { if (!freeOk) return D.ye('剛替你治過，傷藥也得省著用。'); ST.flags.freeHealT = XX.time; save(); try { C.healPlayer(PL.hpMax, true); } catch (e) { PL.hp = PL.hpMax; } return D.ye('傷口敷好了。年輕人，別逞強。'); }, { pri: true, disabled: !freeOk, reason: '十分鐘內只救治一次' }));
    addTaskChoices(d, 'ye', t => D.ye(t));
    {                                                                    // [realms] 易筋鍛骨丹 / 百年老山野參: one a day each
      const back = t => D.ye(t), lv = mLv(), r0 = mR();
      if (r0 === 0 && lv >= 10) { const left = stockLeft('pill_01', 1), poor = coins() < PRICE.pill_01; d.choices.push(ch('買易筋鍛骨丹', () => { if (stockLeft('pill_01', 1) < 1) return back('今日的丹藥賣完了，明日請早。'); if (!pay(PRICE.pill_01)) return back('銅錢不夠。'); useStock('pill_01', 1); give('pill_01'); return back('易筋鍛骨丹，衝關時服下，筋骨自開。（角色面板衝關時勾選服用）'); }, { note: pr(PRICE.pill_01) + '　今日餘 ' + left, disabled: poor || left < 1, reason: left < 1 ? '今日已售罄' : '銅錢不足（需 ' + PRICE.pill_01 + ' 文）' })); }
      if (r0 >= 1 || lv >= 10) { const left = stockLeft('tr_02', 1), poor = coins() < PRICE.tr_02; d.choices.push(ch('買百年老山野參', () => { if (stockLeft('tr_02', 1) < 1) return back('老參難得，一天只出一支。'); if (!pay(PRICE.tr_02)) return back('銅錢不夠。'); useStock('tr_02', 1); give('tr_02'); return back('百年的老參，服下可添內力。'); }, { note: pr(PRICE.tr_02) + '　今日餘 ' + left, disabled: poor || left < 1, reason: left < 1 ? '今日已售罄' : '銅錢不足（需 ' + PRICE.tr_02 + ' 文）' })); }
    }
    if (has('tr_03r')) { const poor = coins() < PRICE.refine; d.choices.push(ch('煉化先天無漏花', () => { if (!take('tr_03r')) return D.ye('……'); if (!pay(PRICE.refine)) { give('tr_03r'); return D.ye('煉丹的炭火錢，三十文。'); } give('tr_03'); return D.ye('這花得用文火慢煨……好了，藥性已化開。後天境參悟過先天功的人服下，可添兩縷先天真氣。'); }, { pri: true, note: pr(PRICE.refine), disabled: poor, reason: '銅錢不足（需 30 文）' })); }     // [realms STEP 4] §7.4
    d.choices.push(buyCh('pill_11', PRICE.pill_11, t => D.ye(t)));
    d.choices.push(buyCh('pill_12', PRICE.pill_12, t => D.ye(t)));
    d.choices.push(buyCh('pill_13', PRICE.pill_13, t => D.ye(t)));
    if (XX.craft && XX.craft.open) d.choices.push(ch('借用丹爐（煉丹）', () => { try { XX.ui.talkClose && XX.ui.talkClose(); } catch (e) { /* */ } XX.craft.open('alchemy'); return null; }, { pri: true, note: '快捷鍵 L' }));
    d.choices.push(ch('兩株艾草換金創散', () => { if (!take('herb', 2)) return D.ye('艾草不夠兩株。'); give('pill_11'); return D.ye('換給你一份止血金創散。'); }, { note: '艾草 ' + has('herb') + '/2', disabled: has('herb') < 2, reason: '需要兩株艾草' }));
    d.choices.push(ch('兩份石蟾酥換小還丹', () => { if (!take('toadVenom', 2)) return D.ye('石蟾酥不夠兩份。'); give('pill_12'); return D.ye('石蟾酥入藥最好。這顆少林小還丹給你。'); }, { note: '石蟾酥 ' + has('toadVenom') + '/2', disabled: has('toadVenom') < 2, reason: '需要兩份石蟾酥' }));
    return d;
  },
  wu(msg) {
    const d = base('wu', msg || '乾糧、淬火石都有，也收你從林子裡帶回來的東西。'), dc = deliverCh('wu', t => D.wu(t)); if (dc) d.choices.push(dc);
    const back = t => D.wu(t);
    d.cols = [{ head: '買', items: [buyCh('ration', PRICE.ration, back), buyCh('it_25', PRICE.it_25, back), buyCh('it_aura_talisman', PRICE.it_aura_talisman, back), buyCh('it_compass', PRICE.it_compass, back), buyCh('eq_rb_01', PRICE.eq_rb_01, back, { disabled: coins() < PRICE.eq_rb_01 || has('eq_rb_01') > 0, reason: has('eq_rb_01') ? '已有一套' : '銅錢不足（需 90 文）' })] },
      { head: '賣', items: sellCols('wu', back, (k, it) => it.kind === 'mat' && k !== 'antiqueCoin' && k !== 'oldCoin'), none: '沒有可賣的山貨' }];
    addTaskChoices(d, 'wu', back);
    if (has('eq_rb_01') && !(ST.gear.robe && ST.gear.robe.id === 'eq_rb_01')) d.choices.push(ch('換上粗布勁裝', () => { equip('robe', 'eq_rb_01'); return D.wu('合身！像個走江湖的了。（氣血 +90、外防 +14）'); }, { pri: true }));
    return d;
  },
  lian(msg) {
    const d = base('lian', msg || '客官喝茶還是聽故事？北邊山上的事，我這兒聽得最多。');
    d.choices.push(ch('來一壺清茶', () => { if (!pay(PRICE.tea)) return D.lian('銅錢不夠。'); addBuff('tea'); return D.lian('雨前的清茶，喝了耳聰目明。（清茶醒神：內力回復 +15%，五分鐘）'); }, { note: pr(PRICE.tea), disabled: coins() < PRICE.tea, reason: '銅錢不足' }));
    addTaskChoices(d, 'lian', t => D.lian(t));
    const next = RUMORS.find(r => !ST.flags['ru_' + r.id]);
    d.choices.push(ch('打聽傳聞', () => { if (!next) return D.lian('新鮮事都說給你聽了，改日再來。'); if (!pay(PRICE.rumor)) return D.lian('銅錢不夠。'); ST.flags['ru_' + next.id] = 1; save(); mkT = -1; toast('輿圖上標記了「' + next.name + '」'); return D.lian(next.line + '\n（輿圖上標記了「' + next.name + '」）'); },
      { note: next ? pr(PRICE.rumor) : '已聽完', disabled: !next || coins() < PRICE.rumor, reason: next ? '銅錢不足' : '沒有新傳聞了' }));
    return d;
  },
  qian(msg) {
    const d = base('qian', msg || '東西好壞，一眼便知。'), back = t => D.qian(t), dc = deliverCh('qian', back); if (dc) d.choices.push(dc);
    d.stones = PL.stones | 0;
    if (has('oldCoin')) d.choices.push(ch('請朝奉鑑定舊錢', () => { take('oldCoin'); give('antiqueCoin'); return D.qian('嗯……這是前朝的古錢，品相不差。值八十文。'); }, { note: '免費', pri: true }));
    const st = PL.stones | 0;
    d.choices.push(ch('以靈石兌銅錢（1 → 20 文）', () => { if ((PL.stones | 0) < 1) return D.qian('仙家的靈石，你身上可沒有。'); try { if (C.addStones) C.addStones(-1); else PL.stones--; } catch (e) { PL.stones = Math.max(0, (PL.stones | 0) - 1); } addCoins(20, 'exchange'); return D.qian('一塊靈石，二十文，童叟無欺。（不收銅錢換回靈石）'); }, { note: '靈石 ' + st, disabled: st < 1, reason: '沒有靈石' }));
    if (st >= 5) d.choices.push(ch('兌五塊靈石（→ 100 文）', () => { if ((PL.stones | 0) < 5) return D.qian('不夠五塊。'); try { C.addStones(-5); } catch (e) { PL.stones -= 5; } addCoins(100, 'exchange'); return D.qian('五塊靈石，一百文。'); }, { note: '靈石 ' + st }));
    { const r = RLM(), sc = r ? r.state().scrap : null;                // [realms] the third 殘頁
      if (sc && !sc.pawn && (ST.main >= 7 || has('it_38'))) {
        const poor = coins() < 60;
        d.choices.push(ch('買下那張殘頁', () => { if (sc.pawn) return back('已經給你了。'); if (!pay(60)) return back('六十文，少一文都不行。'); sc.pawn = 1; r.save(true); give('it_38'); return back('前朝流出的武功殘頁，識貨。（獲得 武林秘籍殘頁）'); }, { note: pr(60), disabled: poor, reason: '銅錢不足（需 60 文）' }));
        if (has('antiqueCoin')) d.choices.push(ch('以前朝古錢換殘頁', () => { if (sc.pawn || !take('antiqueCoin')) return back('……'); sc.pawn = 1; r.save(true); give('it_38'); return back('古錢換殘頁，你不吃虧。（獲得 武林秘籍殘頁）'); }, { note: '前朝古錢' }));
      }
    }
    d.cols = [{ head: '典當', items: sellCols('qian', back, (k, it) => it.kind !== 'quest'), none: '沒有可典當的東西' }];
    return d;
  },
  xubo(msg) {
    const d = base('xubo', msg || '上炷香，走夜路也安心些。');
    d.choices.push(incenseCh(t => D.xubo(t)));
    d.choices.push(buyCh('it_44', PRICE.it_44, t => D.xubo(t)));        // [realms] 安神靜氣紫檀線香
    d.choices.push(ch(ST.respawn === 'temple' ? '已設土地廟為歸處　✓' : '設為歸處（倒下時回到這裡）', () => { setRespawn('temple'); return D.xubo('土地公記下你了。往後若有閃失，魂魄自會回到廟前。'); }, { disabled: ST.respawn === 'temple', reason: '已是歸處' }));
    if (ST.respawn === 'temple') d.choices.push(ch(ST.sect ? '改回宗門為歸處' : '改回家中為歸處', () => { setRespawn(ST.sect ? 'sect' : 'home'); return D.xubo('好，好。'); }));
    return d;
  },
  xuDaniang(msg) { const d = base('xuDaniang', msg || (ST.flags.p_vegPlot ? '艾草拿去給葉郎中，他用得上。' : '西郊靈田剛擴建好了，凡人也能種靈稻與藥草。')); const dc = deliverCh('xuDaniang', t => D.xuDaniang(t)); if (dc) d.choices.push(dc); if (XX.farm && XX.farm.open) d.choices.push(ch('種子鋪與靈田總覽', () => { try { XX.ui.talkClose && XX.ui.talkClose(); } catch (e) { /* */ } XX.farm.open(); return null; }, { pri: true, note: '快捷鍵 G' })); addTaskChoices(d, 'xuDaniang', t => D.xuDaniang(t)); return d; },
  linDaniang(msg) { const d = base('linDaniang', msg || (ST.flags.p_basket ? '路上買點吃的，別餓著。' : '竹籃裡的銅錢，是替你留的。')); const dc = deliverCh('linDaniang', t => D.linDaniang(t)); if (dc) d.choices.push(dc); return d; },
  ashun(msg) { return base('ashun', msg || (ST.flags.p_waterJar ? '朝奉說那是古錢嗎？哇！' : '水缸邊撿到一枚舊錢，你拿去問問朝奉吧！')); },
  zhao(msg) {
    const d = base('zhao', msg || '舊山道崩了。要上仙門，得出西柵門穿過青冥林，走遠記得帶藥。');
    d.choices.push(ch('問路', () => D.zhao('出西柵門往西是青冥林，林子盡頭是天梯腳的問道坪，千級天梯上去便是山門；林子東邊通靈竹林；南湖邊有渡口，北碼頭就在這兒旁邊，兩文錢坐一趟。')));
    d.choices.push(ch('江湖提點', () => D.zhao('竹林裡的竹靈會遠遠丟竹葉鏢，別站著挨；青狐撲人前會伏低身子，看準了就閃。青冥林的灰狼成群，夜裡更凶，西邊虎嘯岩千萬別去。打不過就跑，回鎮上可沒有妖物。')));
    d.choices.push(ferryCh('south', t => D.zhao(t)));
    return d;
  },
  boatman(msg) {
    const m = ST.main, d = base('boatman');
    if (m === 6 && has('crate')) {
      take('crate', has('crate')); addCoins(30, 'quest'); setStage(7, true); qxp(60); toast('交付貨箱，獲得 30 文'); toast('主線・' + MAIN[7].t + '：' + MAIN[7].x);
      d.text = msg || '好，貨我收了。……你要上山？那得先找族長要薦書。';
    } else d.text = msg || (m < 6 ? '要過河？兩文錢，北碼頭到南渡口。' : '雲海上起風了，船得早些靠岸。');
    const dc = deliverCh('boatman', t => D.boatman(t)); if (dc) d.choices.push(dc);
    d.choices.push(ferryCh('north', t => D.boatman(t)));
    return d;
  },
  yunshang(msg) {
    const m = ST.main, d = base('yunshang');
    // [XX route] 問道坪 registration (route.md §6.1): 雲裳 takes the 薦書, gives the 問道牌; joining happens at the 選拔
    const RL = XX.route && XX.route.life, rs = RL && RL.stage ? RL.stage() : '';
    if (!ST.sect && m === 8 && has('letter') && RL && RL.register && RL.register()) {
      d.text = msg || '凡塵中人……沈家的孩子？薦書收下了，名冊上記你一筆。這塊問道牌你拿著。\n千級天梯，九關攔路，十關見門。勝者登階，敗者退下。到得了山門，才有資格參加選拔。';
      d.choices.push(ch('謝師姐', () => null, { pri: true })); return d;
    }
    if (!ST.sect && m === 8 && !RL && has('letter')) { joinSect(); d.text = msg || '薦書在此，靈根亦清。好——自今日起，你便是雲夢宗外門弟子。'; d.choices.push(ch('拜謝', () => null, { pri: true })); return d; }
    d.text = msg || (ST.sect ? '千級天梯上便是宗門。修行之事，靜心為要。'
      : rs === 'climb' ? '問道牌收好。千級天梯，九關攔路，十關見門。敗了便回這裡調息，再上去。'
        : rs === 'plaza' ? '你已登頂，選拔在山門後的廣場。' : '問道坪只收持薦書的人。千級天梯，不是誰都上得去的。');
    if (ST.sect) d.choices.push(ch('請教修行', () => D.yunshang('靈石是修行之資，擊退妖物、服丹回氣都用得上。技能書裡的仙門功法，如今你都可以修習了。')));
    return d;
  }
};
function incenseCh(after) {
  const poor = coins() < PRICE.incense;
  return ch('上香祈福', () => { if (!pay(PRICE.incense)) return after('香火錢不夠。'); addBuff('bless'); tbCall('emote', 'xubo', 'bow'); return after('香煙裊裊。（土地庇佑：移動 +10%、氣血回復 +20%，五分鐘）'); }, { note: pr(PRICE.incense), disabled: poor, reason: '銅錢不足（需 5 文）' });
}
function jobLine() {
  const j = ST.job; if (!j) return '告示上的差事都是正經生意，一次接一件。';
  const J = JOBS.find(q => q.id === j.id); if (!J) return '';
  if (j.kind === 'hunt' && (j.have | 0) >= j.need) return '辦得漂亮！來，這是你的酬勞。';
  return '「' + J.name + '」還沒辦完？' + J.text;
}
function addJobChoices(d, back) {
  const j = ST.job;
  if (j) {
    const J = JOBS.find(q => q.id === j.id);
    if (j.kind === 'hunt' && (j.have | 0) >= j.need && J) d.choices.push(ch('交差・' + J.name, () => { ST.job = null; ST.jobsDone = (ST.jobsDone | 0) + 1; addCoins(J.reward, 'job'); if (J.item) give(J.item, 1); save(); XX.emit('townJob', null); return back('差事完成，得 ' + J.reward + ' 文' + (J.item ? '、' + iname(J.item) : '') + '。'); }, { pri: true, note: '+' + pr(J.reward) }));
    d.choices.push(ch('放棄差事', () => { if (has('parcel')) take('parcel', has('parcel')); ST.job = null; save(); XX.emit('townJob', null); return back('差事退回了。'); }));
    return;
  }
  if (ST.main < 7) return;
  for (const J of JOBS) {
    const lock = J.kind === 'hunt' && isMortalP();       // [realms] 凡人 cannot hurt 妖物
    d.choices.push(ch((J.kind === 'deliver' ? '送件・' : '獵妖・') + J.name, () => takeJob(J.id) ? back('「' + J.name + '」交給你了。' + J.text) : back('接不了。'), { note: lock ? '需後天境' : '+' + pr(J.reward) + (J.item ? '＋丹' : ''), disabled: lock, reason: '需後天境：凡人傷不得妖物' }));
  }
}
function takeJob(id) {
  if (ST.job || ST.main < 7) return false;
  const J = JOBS.find(q => q.id === id); if (!J) return false;
  if (J.kind === 'hunt' && isMortalP()) return false;
  ST.job = J.kind === 'deliver' ? { id, kind: 'deliver', target: J.target, need: 1, have: 0, reward: J.reward, item: 'parcel' } : { id, kind: 'hunt', target: J.type || 'elite', need: J.need, have: 0, reward: J.reward };
  if (J.kind === 'deliver') give('parcel', 1);
  save(); XX.emit('townJob', ST.job); return true;
}
function dropJob() { if (!ST.job) return false; if (has('parcel')) take('parcel', has('parcel')); ST.job = null; save(); XX.emit('townJob', null); return true; }
function boardDialog(msg) {
  const d = { id: 'noticeboard', seal: '鏢', name: '順水鏢局・告示', title: '', coins: coins(), text: msg || (ST.main < 7 ? '告示上貼滿了差事，鏢頭說要先替吳貨郎把貨箱的事辦妥，才肯把差事交給你。' : jobLine()), choices: [] };
  addJobChoices(d, t => boardDialog(t));
  return d;
}
// bag (行囊)
function openBag(msg) { try { XX.ui.talk(bagDlg(msg)); } catch (e) { XX.logErr('townLife.bag', e); } return true; }
function bagDlg(msg) {
  const b = ST.gear.blade, r = ST.gear.robe, o = ST.gear.offhand;
  const gTag = id => {
    const sc = craftScale(id);
    const cm = XX.craft && XX.craft.gearMeta ? XX.craft.gearMeta(id) : null;
    return (cm && cm.qualLabel && cm.qualTier > 0 ? '[' + cm.qualLabel + ']' : '') + ITEMS[id].name + (sc.up > 0 ? ' +' + sc.up : '');
  };
  const d = { id: 'bag', bag: true, seal: '囊', name: '行囊', title: '', coins: coins(), stones: PL.stones | 0, choices: [],
    text: msg || ('佩兵：' + (b ? gTag(b.id) : '空') + '　衣：' + (r ? gTag(r.id) : '尋常布衣') + (o ? '　副手：' + gTag(o.id) : '') + (ST.job ? '\n差事：' + (JOBS.find(q => q.id === ST.job.id) || {}).name : '')) };
  const items = [];
  for (const k in ST.bag) {
    const it = ITEMS[k]; if (!it) continue;
    const eq = (b && b.id === k) || (r && r.id === k) || (o && o.id === k);
    const isGear = !!gearSlotOf(it);
    const verb = it.kind === 'pill' || it.kind === 'treasure' ? '服用' : it.kind === 'use' ? '使用' : isGear ? (eq ? '已裝備' : '裝備') : '';
    const label = isGear ? gTag(k) : it.name;
    items.push(ch((verb ? verb + '・' : '') + label, () => bagDlg(verb && !eq ? useItem(k) : it.desc || it.name), { note: '×' + has(k), small: it.desc && !verb ? '' : '', disabled: false }));
  }
  d.cols = [{ head: '物品', items, none: '行囊空空' }];
  if (b) d.choices.push(ch('卸下佩兵', () => { equip('blade', null); return bagDlg('收起了佩兵。'); }));
  if (o) d.choices.push(ch('卸下副手', () => { equip('offhand', null); return bagDlg('收起了副手。'); }));
  return d;
}

// =====================================================================================================
// 11. interaction: NPCs, ambient barks, gameplay props
// =====================================================================================================
function face(id) { tbCall('face', id, P.x, P.z, 5); }
function talk(id) {
  const n = npcDef(id); if (!n) return false;
  XX.emit('townTalk', id); visit(id); face(id);
  if (n.ambient) { const b = barkOf(n); const k = (ST.flags['b_' + id] | 0) % b.length; ST.flags['b_' + id] = k + 1; const r = npcRec(id) || n; floatAt(r.x, (isFinite(r.y) ? r.y : P.y) + 2.25 * (r.scale || 1), r.z, b[k], '#fff6e2', .85); toast(n.name + '：「' + b[k] + '」'); return true; }
  const f = D[id]; if (!f) return false;
  let d = null; try { d = f(); } catch (e) { XX.logErr('townLife.dialog.' + id, e); d = null; }
  if (!d) return false;
  tbCall('setAnim', id, 'talk');
  d.onClose = () => tbCall('setAnim', id, 'idle');
  try { return XX.ui.talk ? XX.ui.talk(d) : (toast(d.name + '：「' + d.text + '」'), true); } catch (e) { XX.logErr('townLife.talk', e); return false; }
}
function takeProp(id) { const r = propRec(id); if (r) { r.glint = false; r.off = true; } ST.flags['p_' + id] = 1; save(); }
const PROPS = {
  woodshed: {
    label: () => '查看柴房',
    act() {
      if (ST.flags.p_woodshed) { toast('柴房裡只剩柴火了。'); return; }
      if (!ST.sect && (ST.main | 0) < 1) { toast('先去跟沈嬸說一聲吧。'); return; }
      give('woodSword'); give('pill_11', 2); give('oldIron'); give('q_jade_pendant'); addCoins(12, 'woodshed'); equip('blade', 'woodSword'); takeProp('woodshed');
      toast('取得 木劍、無名青玉殘佩、止血金創散 ×2、舊鐵料、12 文'); toast('木劍已佩上（外功 +4）');
      if (ST.main <= 1) { setStage(2); qxp(10); }        // [realms] §3.5 quest 修為: s1 10
    }
  },
  vegPlot: { label: () => '查看菜畦', act() { if (ST.flags.p_vegPlot) return; give('herb', 2); takeProp('vegPlot'); toast('採了兩株艾草'); } },
  basket: { label: () => '查看竹籃', act() { if (ST.flags.p_basket) return; addCoins(8, 'basket'); takeProp('basket'); toast('竹籃裡有 8 文銅錢'); } },
  waterJar: { label: () => '查看水缸', act() { if (ST.flags.p_waterJar) return; give('oldCoin'); takeProp('waterJar'); toast('水缸邊撿到一枚舊錢'); } },
  noticeboard: { label: () => '查看鏢局告示', act() { XX.emit('townTalk', 'noticeboard'); try { XX.ui.talk(boardDialog()); } catch (e) { XX.logErr('townLife.board', e); } } },
  incense: { label: () => '上香', act() { XX.emit('townTalk', 'incense'); try { XX.ui.talk({ id: 'incense', seal: '香', name: '土地廟・香爐', title: '', coins: coins(), text: '香爐裡積了厚厚一層香灰。', choices: [incenseCh(t => ({ id: 'incense', seal: '香', name: '土地廟・香爐', coins: coins(), text: t, choices: [] }))] }); } catch (e) { XX.logErr('townLife.incense', e); } } },
  northPier: { label: () => '北碼頭・搭渡船', act() { XX.emit('townTalk', 'northPier'); try { XX.ui.talk({ id: 'northPier', seal: '渡', name: '北碼頭', title: '', coins: coins(), text: '小船靠在石階下，船家在南渡口。坐一趟兩文錢。', choices: [ferryCh('south', t => ({ id: 'northPier', seal: '渡', name: '北碼頭', coins: coins(), text: t, choices: [] }))] }); } catch (e) { XX.logErr('townLife.pier', e); } } },
  crate: {
    label: () => (ST.main === 5 && !ST.flags.moxaLit && has('moxa') && (ST.flags.crateKills | 0) < 3 ? '點燃艾香' : '取回貨箱'),
    act() {
      if (ST.main !== 5) { toast('一只破了角的貨箱。'); return; }
      if (!ST.flags.moxaLit && has('moxa') && (ST.flags.crateKills | 0) < 3) { lightMoxa(); return; }     // [realms] 〔F〕點燃艾香 (2 s)
      if (!ST.flags.moxaLit && (ST.flags.crateKills | 0) < 3) { toast('竹靈還在附近！'); return; }
      give('crate'); ST.flags.crate = 1; give('pill_12'); takeProp('crate'); setStage(6, true); qxp(80);
      toast('取回貨箱，獲得少林小還丹'); toast('主線・' + MAIN[6].t + '：' + MAIN[6].x);
    }
  },
  well: { label: () => '查看水井', act() { toast('井水清涼，映著一方灰白的天。'); } }
};
function propOff(p) {
  if (p.id === 'crate') return ST.main !== 5 || !!ST.flags.crate || (!ST.flags.moxaLit && !has('moxa') && (ST.flags.crateKills | 0) < 3) || MOXA.on;
  if (p.id === 'woodshed' && !ST.sect && (ST.main | 0) < 1) return true;   // [L5] 沈嬸 sends you there first
  if (/^(woodshed|vegPlot|basket|waterJar)$/.test(p.id)) return !!ST.flags['p_' + p.id];
  if (p.id === 'northPier') { if (RIDE.on && performance.now() - RIDE.t > 6000) RIDE.on = false; return RIDE.on; }
  return false;
}
const REG = [], PIT = {}; let regSrc = '';
function bindAll() {
  const pfx = XX.playerFx; if (!pfx || !pfx.addInteractable) return false;
  for (const f of REG) { try { f(); } catch (e) { /* stale */ } } REG.length = 0;
  for (const n of WT.npcs) {
    const rec = npcRec(n.id); if (!rec) continue;
    rec.label = (n.ambient ? '搭話・' : '交談・') + n.name; rec.onInteract = () => talk(n.id); if (!(rec.r > 0)) rec.r = 2.4;
    // bystanders: shorter reach; functional NPCs: priority (阿蓮 stands among the tea guests, 吳貨郎 near a stall …)
    if (n.ambient) rec.r = Math.min(rec.r, 1.8); else rec.prio = 1.5;
    REG.push(pfx.addInteractable(rec));
  }
  for (const p of WT.props) {
    const A = PROPS[p.id]; if (!A) continue;
    const rec = propRec(p.id); if (!rec) continue;
    // our own prompt record (props never move): ground y from the terrain — a lane-B record may carry the town level
    // (1.6) for props out in the wild such as the bamboo crate (ground 7.35), and the prompt needs |Δy| < 3
    const gy = groundAt(rec.x, rec.z, 'p:' + p.id), y = isFinite(rec.y) && Math.abs(rec.y - gy) < 1.2 ? rec.y : gy;
    const it = { id: p.id, x: rec.x, y, z: rec.z, r: Math.max(rec.r > 0 ? rec.r : (p.r || 1.8), 2.3),   // props sit against walls / counters: the body stops ~1.9 m short
      label: A.label, onInteract: () => { XX.emit('townTalk', p.id); A.act(); syncProps(); }, off: false, rec };
    if (p.id === 'northPier') it.r = Math.max(it.r, 3.6);              // the pier prop stands in 鎮口潭: reachable from the quay
    PIT[p.id] = it;
    rec.off = it.off = propOff(p); if (rec.off && p.id !== 'crate') rec.glint = false;
    REG.push(pfx.addInteractable(it));
  }
  regSrc = TB() ? 'town' : 'static';
  return true;
}
function syncProps() {
  for (const p of WT.props) { if (!PROPS[p.id]) continue; const r = propRec(p.id); if (!r) continue; const off = propOff(p); r.off = off; if (PIT[p.id]) PIT[p.id].off = off; if (/^(woodshed|vegPlot|basket|waterJar)$/.test(p.id)) r.glint = !off && !ST.flags['p_' + p.id]; else if (p.id === 'crate') r.glint = ST.main === 5 && !ST.flags.crate; }
  // ambient NPCs off-roster (day-only at night, night-only by day) have no prompt; the boatman during a crossing neither
  const nt = isNightT();
  for (const n of WT.npcs) { const r = npcRec(n.id); if (!r) continue; r.off = (n.day && nt) || (n.night && !nt) || (n.id === 'boatman' && RIDE.on) || false; }
}
function isNightT() { const t = (typeof S !== 'undefined' && S && isFinite(S.tod)) ? S.tod : 12; return t >= 19.5 || t < 5.5; }
XX.on('townReady', () => { try { bindAll(); syncProps(); } catch (e) { XX.logErr('townLife.rebind', e); } });

// =====================================================================================================
// 12. ticks: buffs, crate, dojo, drills, rumours visited, free-stage timer, B-late rebind
// =====================================================================================================
let slowT = 0, buffSaveT = 0, lastTod = null, forestT = -99;
XX.reg('tick', function townLifeTick(dt) {
  if (!ST) return;
  if (XX.state === 'play' && dt > 0) {
    let gone = false; for (const k in ST.buffs) { ST.buffs[k] -= dt; if (ST.buffs[k] <= 0) { delete ST.buffs[k]; gone = true; toast((BUFFS[k] ? BUFFS[k].name : '增益') + '已散'); } }
    if (gone) { save(); recalc(); }
    if ((buffSaveT += dt) > 10) { buffSaveT = 0; if (Object.keys(ST.buffs).length) save(); }
    drillTick(dt);
    gatherTick(dt); moxaTick(dt); lessonTick(dt);                        // [realms]
    for (const k in ST.taskCd) { ST.taskCd[k] -= dt; if (ST.taskCd[k] <= 0) delete ST.taskCd[k]; }
    ST.pt = (ST.pt || 0) + dt;
    { let t = 12; try { t = S.tod; } catch (e) { t = 12; } if (isFinite(t)) { if (lastTod != null && lastTod - t > 12) newDay(); lastTod = t; } }
  }
  slowT -= dt; if (slowT > 0) return; slowT = .25;
  if (XX.state !== 'play' && XX.state !== 'paused') return;
  crateTick(); dojoTick(); syncProps(); gatherSync();
  if (regSrc !== 'town' && TB()) bindAll();
  for (const r of RUMORS) if (ST.flags['ru_' + r.id] && !ST.flags['rv_' + r.id] && hyp(P.x - r.x, P.z - r.z) < 25) { ST.flags['rv_' + r.id] = 1; save(); mkT = -1; toast('尋得傳聞之地・' + r.name); }
  if (ST.main === 9 && !ST.flags.freeHide && XX.state === 'play') { ST.flags.freeT = (ST.flags.freeT || 0) + .25; if (ST.flags.freeT > 600 || (XX.zone && XX.zone.id === 'sect' && ST.flags.freeT > 30)) {   /* [XX route] joining happens on the plaza: show it a while first */ ST.flags.freeHide = 1; save(); } }
}, 'townLifeTick');
XX.onReady(function townLifeInit() { bindAll(); syncProps(); applyRespawnIfPlaying(); gatherInit(); if (XX.enemySys && XX.enemySys.zonePop && XX.enemySys.zonePop.forestEdge) XX.enemySys.zonePop.forestEdge.suppress = crateSuppress; }, 'townLifeInit');
// [realms] a 凡人 walking into 青冥林 is warned once a minute
XX.on('enterZone', z => { if (!z || !FOREST_Z[z.id] || XX.state !== 'play' || !isMortalP() || XX.time - forestT < 60) return; forestT = XX.time; toast('青冥林・妖物橫行'); toast('凡人之軀傷不得妖物，先練出內力再來。'); });
function applyRespawnIfPlaying() { if (XX.state === 'play') applyRespawn(); }

// =====================================================================================================
// 13. public API (§7.4) + debug
// =====================================================================================================
XX.townLife = {
  get state() { return ST; },
  items: ITEMS, buffs: BUFFS, jobs: JOBS, rumors: RUMORS, main: MAIN, prices: PRICE,
  coins, addCoins, has, give, take, equip, gearMods, gearSlotOf, recalc, useItem, addBuff, buffList,
  quest, setStage, markers, talk, job: () => ST.job, takeJob, dropJob,
  respawnLabel, setRespawn, joined: () => !!ST.sect, joinSect,
  showCoins: () => !ST.sect || !!(WT.isTown && WT.isTown(P.x, P.z)) || (XX.zone && XX.zone.id === 'town'),
  begin, openBag, ferry, startDrill, drill: () => ({ on: DR.on, ok: DR.ok, seq: DR.seq, cue: DR.cue ? +DR.cue.t.toFixed(2) : null }),
  crateMobs: () => CM.slice(), board: () => { try { XX.ui.talk(boardDialog()); return true; } catch (e) { return false; } },
  prop: id => { const A = PROPS[id]; if (!A) return false; XX.emit('townTalk', id); A.act(); syncProps(); return true; },
  load: loadState, save, bindAll, source: () => regSrc, refreshMarkers: () => { mkT = -1; }, iname, gear: () => ST.gear,
  // [realms] the mortal stage
  tasks: TASKS, takeTask, handTask, lessons: LESSONS, startLesson, lesson: () => ({ on: LS.on, n: LS.n, left: LS.left, m: LQE.m, r: LQE.r }), lessonsDone,
  gatherNodes: () => GNODES, startGather, gathering: () => !!GA.node, lightMoxa, moxa: () => ({ on: MOXA.on, flee: MOXA.flee }), newDay,
  // test helper: click the dialog button whose label contains `text` (the real HUD button)
  pick(text) {
    const bs = document.querySelectorAll('#xhTalk.on button'); for (const b of bs) { if (b.textContent.indexOf(text) >= 0) { b.click(); return true; } }
    return false;
  },
  // test / debug: stand at a site door (or an npc / prop)
  goto(id) {
    const s = siteOf(id), n = npcRec(id) || (s && s.npc ? npcRec(s.npc) : null), p = n ? null : propRec(id);
    let x, z;
    if (n) { const door = s ? s.door : [n.x + Math.sin(n.yaw || 0) * 2, n.z + Math.cos(n.yaw || 0) * 2]; let dx = door[0] - n.x, dz = door[1] - n.z; const l = hyp(dx, dz) || 1; dx /= l; dz /= l; x = n.x + dx * 1.6; z = n.z + dz * 1.6; }
    else if (p) { x = p.x + 1.2; z = p.z; }
    else if (s) { x = s.door[0]; z = s.door[1]; }
    else return null;
    const fx = n ? n.x : p ? p.x : x, fz = n ? n.z : p ? p.z : z + 1;
    try { XX.teleport(x, z, Math.atan2(fx - x, fz - z)); } catch (e) { return null; }
    return XX.debug.pos;
  }
};
