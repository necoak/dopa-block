// 静的チェック（tools/check.mjs）の、ゲームごとのデータ（持ち主：qa）。
// 検査の仕組みは tools/check.mjs にあり、ここには「どの言葉を成果物に入れないか」だけを書く。
//
// FORBIDDEN：成果物（dist の2枚）と src/ に入れない言葉。pattern は正規表現の文字列で、NFKC に正規化した1行に、
//   大文字小文字を区別せず当てる。実在の大会名・団体名・選手名・チーム名、既存のゲームや漫画の作品名と技名・能力名を入れる。
//   日常語と衝突する語（人名の姓、カタカナの一般語）は、誤検知が少なくなるようフルネームや固有の形だけに絞る。
// HIDDEN：画面に出さない言葉（dist の2枚だけに当てる。例：ドパ拳の具体的な傷病名）。なければ words を空にする。
// EXAMPLES：tests/static/check.test.js が使う見本。
//   allowed は「企画書で使うと決めた言葉」（禁止語に当たってはいけない）、banned は「取りこぼしてはいけない言葉」。
//   禁止語を足すときは、ここの allowed も見直す。
//
// 新しいゲームでは、企画書の「権利」の節に合わせて、ゲームの題材のグループを足す（シリーズ共通のグループは残す）。

// 語の切れ目（空白・中黒・アンダースコア・ハイフン）。「色 ブロック」「colorBlock」「color-block」の書き方をまとめて当てる
const SEP = '[\\s・_-]?';

export const FORBIDDEN = [
  {
    group: '既存の育成ゲーム・スロットゲームの作品名（シリーズ共通）',
    words: [
      { pattern: 'パワプロ' },
      { pattern: 'パワフルプロ野球' },
      { pattern: 'プロ野球スピリッツ' },
      { pattern: 'ウマ娘' },
      { pattern: 'ダビスタ' },
      { pattern: 'ダービースタリオン' },
      { pattern: 'サカつく' },
      { pattern: 'ベストイレブン' },
      { pattern: '野球人生スロット' },
    ],
  },
  {
    // 一般名詞（ブロック、パズル、出口、block、color、jam など）は当てず、作品名の形だけを当てる。
    // 日常語や識別子と衝突するので入れていないもの：ラッシュアワー、ズーキーパー、英語の columns・same game、数字だけの作品名
    group: '既存のパズルゲームの作品名（ドパブロックの題材）',
    words: [
      // 色ブロックを出口から出すもの、ブロックをずらすもの
      { pattern: `カラー${SEP}ブロック${SEP}ジャム` },
      { pattern: `colou?r${SEP}block${SEP}jam` },
      { pattern: `ブロック${SEP}ジャム${SEP}3D` },
      { pattern: `block${SEP}jam${SEP}3d` },
      { pattern: `(?<![a-z])unblock${SEP}me(?![a-z])` }, // unblockMove などの識別子は当てない
      { pattern: '倉庫番' },
      { pattern: 'sokoban' },
      // 落ち物
      { pattern: 'テトリス' },
      { pattern: 'tetris' },
      { pattern: 'ぷよぷよ' },
      { pattern: 'プヨプヨ' },
      { pattern: `puyo${SEP}puyo` },
      { pattern: 'コラムス' }, // 英語の columns は CSS の語なので当てない
      { pattern: `ドクター${SEP}マリオ` },
      { pattern: `(?<![a-z])dr\\.?${SEP}mario` },
      { pattern: 'パネルでポン' },
      { pattern: `ミスター${SEP}ドリラー` },
      { pattern: `(?<![a-z])mr\\.?${SEP}driller` },
      { pattern: 'ルミネス' },
      { pattern: '(?<![a-z])lumines(?![a-z])' }, // luminescent は当てない
      // 木のブロックのはめ込み、盤のはめ込み、ブロック崩し
      { pattern: `ブロック${SEP}ブラスト` },
      { pattern: `block${SEP}blast` },
      { pattern: 'blockudoku' },
      { pattern: 'woodoku' },
      { pattern: 'ブロックス(?![ァ-ヺー])' }, // 「ブロックスライド」などは当てない
      { pattern: 'blokus' },
      { pattern: 'アルカノイド' },
      { pattern: 'arkanoid' },
      // そのほかの消しもの
      { pattern: 'パズドラ' },
      { pattern: `パズル${SEP}(?:&|アンド)${SEP}ドラゴン` },
      { pattern: `puzzle${SEP}(?:&|and)${SEP}dragons` },
      { pattern: `キャンディー?${SEP}クラッシュ` },
      { pattern: `candy${SEP}crush` },
      { pattern: 'ビジュエルド' },
      { pattern: 'bejeweled' },
      { pattern: 'ツムツム' },
      { pattern: `tsum${SEP}tsum` },
      { pattern: `トゥーン${SEP}ブラスト` },
      { pattern: `toon${SEP}blast` },
      { pattern: `トイ${SEP}ブラスト` },
      { pattern: `toy${SEP}blast` },
      { pattern: `ロイヤル${SEP}マッチ` },
      { pattern: `royal${SEP}match(?![a-z])` },
      { pattern: 'ガーデンスケイプ' },
      { pattern: 'gardenscapes' },
      { pattern: 'ホームスケイプ' },
      { pattern: 'homescapes' },
      { pattern: 'さめがめ' },
    ],
  },
  {
    // 「上に丸い突起の付いた組み立てブロック」の玩具（企画書8節）。
    // 会社名のうち、人の姓と重なるもの（カワダ）は入れていない
    group: '組み立てブロックの玩具の商品名・会社名（ドパブロックの題材）',
    words: [
      { pattern: '(?<!ア)レゴ(?!リ)' }, // アレゴリー、レゴリスは当てない
      { pattern: '(?<![a-z])legos?(?![a-z])' }, // titleGoal のような識別子は当てない
      { pattern: `(?<![a-z])lego${SEP}(?:block|brick|land|duplo)` },
      { pattern: 'デュプロ' },
      { pattern: '(?<![a-z])duplo(?![a-z])' }, // addUploader は当てない
      { pattern: `ダイヤ${SEP}ブロック` }, // ◆の印のブロックは「◆のブロック」と書く
      { pattern: `(?<![a-z])dia${SEP}blocks?(?![a-z])` }, // mediaBlock は当てない
      { pattern: `ナノ${SEP}ブロック` },
      { pattern: `(?<![a-z])nano${SEP}blocks?(?![a-z])` },
      { pattern: 'ラキュー(?!ト)' }, // 「キラキュート」は当てない
      { pattern: '(?<![a-z0-9_$])laq(?![a-z0-9_$])' },
      { pattern: 'ヨシリツ' },
      { pattern: `メガ${SEP}ブロック` }, // 大きいブロックの呼び名にも使わない
      { pattern: `mega${SEP}bloks` }, // megaBlock は当てない（商品名のつづりは bloks）
      { pattern: `(?:学研|ガッケン)の?${SEP}ニューブロック` }, // 「ニューブロック」だけなら当てない
      { pattern: 'マグフォーマー' },
      { pattern: 'magformers' },
      { pattern: 'マテル社' },
      { pattern: '(?<![a-z])mattel(?![a-z])' },
      { pattern: `(?<![a-z])k['’]nex` },
    ],
  },
];

export const HIDDEN = {
  label: 'ゲームごとに決める。見本のゲームにはない',
  instead: '企画書の言い方に替える',
  words: [],
};

export const EXAMPLES = {
  allowed: [
    // ドパブロックの画面と src/engine/config.js で使う言葉
    'ドパブロック', 'ドパ級', '通常', '接待', 'クリア', 'れんぞく', 'いちばん長いれんぞく', 'スイスイ出して、ぜんぶ消す', 'つかった手数', 'もう1回', 'タイトルへ',
    'どんどん けす',
    // 日常語と衝突しそうなもの
    'プロ', 'ベスト', 'イレブン', '人生', 'スピリット',
    // ドパブロックの企画書で使う言葉
    'ブロック', '色ブロック', 'パズル', '出口', '連鎖', '7 れんぞく', 'スイスイ', '下ごしらえ', 'ドパリール', 'ドパモード',
    'アイテム', 'ハンマー', 'バクダン', 'ロケット', 'いろけし',
    '模型', '図鑑', 'いえ', 'きょうりゅう', 'おしろ', 'くじら', 'ロボット',
    'かけら', '持ち手数', '最短手数', '1手もどす', 'おわる', '組み立てブロック', 'ゼリー', '◆のブロック', 'ダイヤのブロック',
    // 作品名・商品名の一部と重なる一般の言葉
    'カラー', 'ジャム', 'ブラスト', 'クラッシュ', 'マッチ', 'ラッシュ', 'ニューブロック',
    'ブロックを出口から出す', 'ブロックすう', 'ブロックスライド', 'アレゴリー', 'レゴリス', 'キラキュート', 'イルミネーション',
    // 識別子
    'block', 'blocks', 'board', 'color', 'jam', 'colorBlock', 'blockJam', 'blast', 'columns', 'grid-template-columns',
    'unblockMove', 'sameGame', 'titleGoal', 'ruleGo', 'addUploader', 'mediaBlock', 'megaBlock', 'luminescence', 'goalQueue',
  ],
  banned: [
    // 育成ゲーム・スロットゲーム
    'パワプロ', '実況パワフルプロ野球', 'ウマ娘', 'ダービースタリオン', '野球人生スロット',
    // パズルゲーム
    'カラーブロックジャム', 'カラー・ブロック・ジャム', 'Color Block Jam', 'colorBlockJam', 'ブロックジャム3D', 'Block Jam 3D',
    'Unblock Me', '倉庫番', 'Sokoban', 'テトリス', 'TETRIS', 'ＴＥＴＲＩＳ', 'ﾃﾄﾘｽ', 'ぷよぷよ', 'プヨプヨ', 'Puyo Puyo', 'コラムス',
    'ドクターマリオ', 'Dr. Mario', 'パネルでポン', 'ミスタードリラー', 'Mr. Driller', 'ルミネス', 'Lumines',
    'ブロックブラスト', 'Block Blast', 'Blockudoku', 'Woodoku', 'ブロックス', 'Blokus', 'アルカノイド', 'Arkanoid',
    'パズドラ', 'パズル&ドラゴンズ', 'パズル＆ドラゴンズ', 'Puzzle & Dragons', 'キャンディークラッシュ', 'Candy Crush',
    'ビジュエルド', 'Bejeweled', 'ツムツム', 'Tsum Tsum', 'トゥーンブラスト', 'Toon Blast', 'トイブラスト', 'Toy Blast',
    'ロイヤルマッチ', 'Royal Match', 'ガーデンスケイプ', 'Gardenscapes', 'ホームスケイプ', 'Homescapes', 'さめがめ',
    // 組み立てブロックの玩具
    'レゴ', 'レゴブロック', 'LEGO', 'LEGOLAND', 'legoBlock', 'デュプロ', 'DUPLO', 'ダイヤブロック', 'diablock',
    'ナノブロック', 'nanoblock', 'ラキュー', 'LaQ', 'ヨシリツ', 'メガブロック', 'MEGA BLOKS', '学研ニューブロック', 'ガッケンのニューブロック',
    'マグフォーマー', 'Magformers', 'マテル社', 'Mattel', "K'NEX",
  ],
  hiddenBanned: [],
  hiddenAllowed: [],
};
