# 发版清单（人工两道，不靠记性）

这份清单只收“已经重复犯过三次以上”的坑。每条都要求原始输出，不接受“我记得做过”。

## 1 云主机落证：先跑，后写

发版收尾时，汇总里出现“云主机 reset 到某个 SHA”的句子之前，必须满足两件事：

1. 在 VM 实跑并把输出原样追加到 `docs/evidence/<版本>-vm.txt`：`git rev-parse HEAD`、`git log -1 --format='%H %s'`、`git status --porcelain`。
2. 汇总引用的 SHA 与上面 `HEAD=` 那一行逐字相同。

落证之后如果还要加 docs 提交，句子只写时点，不写“最终 HEAD”：

> VM 停在 `<有落证的 sha>`（跑测与 tag 都指向它）；此后只追加若干条 docs 提交，`git diff <有落证的 sha>..<当前 HEAD> -- lib/ test/ scripts/ package.json package-lock.json` 为空。

禁止把当前 HEAD 直接写成“已 reset 到”，也禁止写“最终 HEAD `<sha>`”——那行字在下一次 docs 提交后就会过期，这正是 4.6.19 与 4.6.20 两次被复核抓到的同一个错型。

历史教训：4.6.17 无 rev-parse → 4.6.18 补 `1808097` → 4.6.19 又冒出无落证的 `2617a5aa`。同一个坑连着三轮，就是流程问题，不是记性问题。

## 2 测试提交与最终 HEAD 分离时，先对齐再引用

- `.tap` 与 `docs/evidence/<版本>.json` 只对**跑测的那个提交**有效。evidence 里的 `commitSha` 由 `scripts/tap-evidence.mjs` 当场从 `git rev-parse HEAD` 写入，缺这个字段就不算落证；`tapSha256` / `tapBytes` 记录的是 TAP 字节本身，任何人重算归档 TAP 即可比对。
- 推送通道会改写 SHA 时，用 `--commit <远端 sha> --commit-source "flag (remote sha after push)"` 在生成时一次写清来源，**不许**事后编辑归档 JSON：手改出来的值脚本复现不了，下一轮复核必然当作造假线索。
- 发版后追加的 docs 提交不改代码树时，可以写“代码树与 `<跑测 sha>` 相同”，但不要说“在最终 HEAD 上测过”。
- 交付前跑一次 `git diff <跑测 sha>..<当前 HEAD> -- lib/ test/ scripts/ package.json package-lock.json`，输出必须为空；不为空就重测，不许拿旧 TAP 充数。

## 3 汇总里的每个数都要有仓库内的出处

按类型指定，不要笼统说“能查到”：

- **测试数、通过/失败/跳过、duration**：`docs/evidence/<版本>.json`。原始分列行以 `.test-results.tap` / `<版本>-vm.tap` 为准；`summaryLine` 是汇总行，不是 TAP 字面行。
- **包数与字节数**：归档 `npm pack --dry-run --json` 的原始输出为 `docs/evidence/<版本>-pack.json`，汇总引用其中 `entryCount` / `size`。
- **Release id、资产 id、tag object、commit SHA**：归档 GitHub API 与 `npm run verify:release` 的原始输出为 `docs/evidence/<版本>-release-api.txt`。
- **记忆条目**：写 `note#<id>` 并给出 `problem-key`。

归档一律“先写 `$env:TEMP` 再 copy”，JSON 无 BOM。

## 4 每次发版必跑（5 条 npm 命令 + 1 个前置脚本）

```
npm test                       # 全量；TAP 落到 .test-results.tap
node scripts/tap-evidence.mjs  # 前置脚本，写 docs/evidence/<版本>.json（含 commitSha / tapSha256）
npm run check                  # 必须在最终 HEAD exit 0
git push origin main
npm run release:publish -- --version <版本> --commit <sha> --notes-file <说明>
                               # 内部先跑 check:release，失败即不签名、不上传；tag 由 Release 创建/绑定
npm run verify:release -- --tag v<版本>
npm run setup
```

`release:publish` 是唯一发布动作；不要再手工先跑 `sign-release.mjs` 再单独上传资产，否则 gate 会被绕过。`check:release` 依赖归档 TAP 哈希，不能在普通 CI 或 tag checkout 上跑：CI 的 `npm test` 会重写 TAP 字节。

`npm run check` 必须在**最终 HEAD**上 exit 0，而不是在某个中间提交上。实践教训（4.6.20）：push 会改写提交 SHA，若 `docs/UPDATES.md` 记的是本地 SHA，远端新克隆一跑就红。正确顺序是 push 之后 `git fetch && git reset --hard origin/main`，再 `npm run update-log` 并提交这一条，最后在最终 HEAD 复跑 `npm run check`。update-log 提交本身不进 `UPDATES.md`，所以不必无限重跑。

五条 npm 命令都过、且最终 HEAD 的 check exit 0，才允许写“已发布”。

## 5 完成报告不许写死最终 HEAD

完成报告（`docs/COMPLETION-<版本>-*.md`）里只能出现时点表述：

- “`npm run check` 在 `<sha>` 上 exit 0（当时 `update log covers <N> recorded commit hashes`）”
- 加上“此后 main 只追加了 `<...>` 这些 docs 提交，`git diff <sha>..<当前 HEAD> -- lib/ test/ scripts/ package.json package-lock.json` 为空”

写“最终远端 main `<sha>`”“最终 HEAD `<sha>` 上 check 通过”算不合格：这条清单一删模板，报告自己又写回去，就会在下一笔 docs 提交后立即过期。4.6.19、4.6.20、4.6.21 已经连续三次栽在同一句话上。

## 6 发版记忆回写：版本事实只写一条

`版本` 是 single canonical，`当前发布版本`、`当前版本`、`最新Release` 共用一个 active 对象槽位。发版回写按下面执行：

- 只写一条 active 版本事实：`全息记忆 · 当前发布版本 · <版本>`。
- Release URL、Release id、资产清单和测试证据写进 note（例如 `release-<版本>` / `release-<版本>-final`），不要另写 `最新Release` fact。否则后写的 URL fact 会关闭版本号 fact，或者自己被 `forget`，最终只剩一半信息。
- 若确实需要把 URL 变成可检索 fact，先给 URL 建立独立 canonical 类别并补审计与检索回归；不要塞进 `版本` 组（M37，4.9.38 裁决）。

