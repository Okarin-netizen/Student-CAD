// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// ボタンの説明(マウスをのせる・長押しすると出る)。
// ボタンの data-testid をキーにする。ボタンに data-tip があれば、そちらを使う。
// 文は専門用語(「スケッチ」)で書いてよい。画面に出すとき terms.ts の screenWords で、ふだんの言葉(「絵」)にする。

export const TIPS: Record<string, string> = {
  // 上の帯
  "go-top": "トップページ(入口の画面)へもどります。作品は自動で保存されているので、「つづきから」で続けられます",
  undo: "1つ前の状態にもどします(Ctrl+Z)",
  redo: "もどした作業を やりなおします(Ctrl+Y)",
  "open-variables": "ほかの寸法の基準になる数に名前をつけます。数を変えると、それを使っている寸法がまとめて変わります",
  "open-file-menu": "トップページへもどる・新しく作る・ファイルをひらく・保存する・作品について(材料・メモ)・課題を作る・専門用語の切りかえ・このアプリについて",
  "file-new": "新しい作品を作ります。ひな形(名札・コースターなど)からも始められます",
  "file-open": "保存しておいた作品ファイル(.scad.json)をひらきます",
  "save-file": "作品をファイル(.scad.json)に保存します。ほかの端末でもひらけます",
  "file-assignment": "先生用: 大きさや使う作業などの条件をつけた課題ファイルを作ります",
  "pro-terms": "ボタンの名前を、Onshape・SolidWorks と同じ専門用語にします(もう一度えらぶと元にもどります)",
  "file-work-info": "材料(木・アクリル・PLA の色)をえらんで立体の見た目を変えます。だれが何に使うか・工夫した点のメモも書けます",
  "file-about": "このアプリの版・作った人・ライセンスと、ネットがなくても開けるかを見ます",
  // 手順の帯
  "new-sketch": "面をえらんで、その上に線・長方形・円などで形をかきます。立体づくりは ここから始めます",
  "new-extrude": "かいた形を まっすぐ持ち上げて立体にします。「けずる」にすると穴やみぞを作れます",
  "new-revolve": "かいた形を、軸のまわりにぐるっと回して立体にします(コップ・こま・びん)",
  "new-fillet": "立体の角(辺)をえらんで、丸めたり ななめに切り落としたりします",
  "open-more": "対称にする・ならべる・つなぐ・なぞる・くりぬく・うごかす など、そのほかの作業",
  "open-primitive": "絵をかかずに、直方体・円柱・球・円すいを 大きさの数で置く",
  "open-export": "3Dプリンターや ほかの CAD で使うファイル(STL・3MF・STEP)に書き出します",
  "open-drawing": "立体から図面(第三角法・等角図・キャビネット図)をかいて、印刷・PDF・DXF で出します",
  "open-submit": "作品・STL・図面・絵をまとめた提出用ファイル(ZIP)を作ります",
  "open-ar": "カメラの画面に、作った立体を実物大で出します。机の上に置いて、まわりから見られます(Chromebook・パソコンは、印刷したマーカーを使います)",
  // 作ったものの一覧
  "start-replay": "作った順に、形ができていく様子を再生します",
  "tree-edit": "えらんだ作業の数や形を直します",
  "tree-delete": "えらんだ作業を消します",
  // スケッチ
  "sketch-done": "スケッチをかき終えて、立体を作る作業へ進みます",
  "sketch-cancel": "このスケッチをやめます(かいた線は残りません)",
  // 作業の画面
  "op-ok": "この内容で作業を決めます",
  "op-flip": "向きを反対にします",
  "op-preview": "できあがりの形を見ながら決めます",
  // 図面
  "drawing-close": "3D の画面にもどります",
  "drawing-thirdAngle": "正面図・平面図・右側面図の3つで、形を正確に表します",
  "drawing-isometric": "3本の軸を 120° ずつにして、立体の感じが分かるようにかきます",
  "drawing-cabinet": "正面はそのままの形で、奥行きを 45° に半分の長さでかきます",
  "drawing-hidden": "見えない所の線(かくれ線)を点線でかきます",
  "drawing-dims": "寸法(長さ・直径・半径)を入れます",
  "drawing-with-iso": "三面図のあいている所に、等角図をそえます",
  "drawing-student-id": "4けたの学籍番号。表題欄と、保存するファイルの名前に入ります",
  "drawing-author": "作った人の名前。表題欄と、保存するファイルの名前に入ります",
  "drawing-material": "作る材料(PLA・ヒノキなど)。表題欄に入ります",
  "dim-add": "図の点(●)を2つタップすると、その間の寸法が入ります",
  "dim-erase": "いらない寸法の数字をタップして消します",
  "dim-reset": "足した寸法・消した寸法を、すべてもとにもどします",
  "drawing-print": "A4 横で印刷します。PDF に保存すると、ファイル名は「学籍番号_氏名_作品名」になります",
  "drawing-svg": "図面を SVG(きれいな絵のファイル)で保存します",
  "drawing-dxf": "図面を DXF で保存します。ほかの CAD でひらけます",
  "drawing-laser": "上から見た形を 1:1 の DXF にします。レーザー加工機のソフトでひらけます",
  // 2D製図(2026-12-12)
  "top-draft": "用紙(A4)に、線・円・文字で 2D の図面をかきます。3D の作品とは別に保存されます",
  "draft-go-top": "トップページへもどります。図面は自動で保存されているので、「2Dの図面をかく」で続けられます",
  "draft-undo": "1つ前の状態にもどします(Ctrl+Z)",
  "draft-redo": "もどした作業を やりなおします(Ctrl+Y)",
  "draft-file-menu": "トップページへもどる・新しく作る・ひらく・保存・印刷(PDF)・SVG・DXF",
  "draft-number": "長さ・直径などを、数字で入れて決めます。向きは、いま指(マウス)がある方になります",
  "draft-line-end": "続けてかいている線を、ここで終わりにします",
  "draft-pending-cancel": "置いた点をやめて、かき直します",
  "draft-delete-selected": "えらんだ線・円・文字をけします",
  "draft-print": "用紙の大きさのまま印刷します。PDF にも保存できます",
  "draft-svg": "図面を SVG(きれいな絵のファイル)で保存します",
  "draft-xform-move": "えらんだ線を、もとの点 → 先の点 の順にタップして うごかします",
  "draft-xform-copy": "えらんだ線の写しを、もとの点 → 先の点 の順にタップして作ります",
  "draft-xform-rotate": "えらんだ線を、中心の点をタップして、角度を入れて回します",
  "draft-xform-mirror": "えらんだ線の写しを、鏡にする線の反対側に作ります(左右対称の形に)",
  "draft-round-round": "角を円弧で丸めます",
  "draft-round-chamfer": "角を ななめに切り落とします(面取り)",
  "draft-modify-cancel": "とちゅうまでの操作をやめます",
  "draft-dxf": "図面を DXF(実物の mm)で保存します。Jw_cad・レーザー加工機のソフトなどで開けます",
};

/** 要素の説明。data-tip、なければ data-testid から探す */
export function tipFor(el: Element): string | null {
  const own = el.getAttribute("data-tip");
  if (own) return own;
  const id = el.getAttribute("data-testid");
  return (id && TIPS[id]) || null;
}
