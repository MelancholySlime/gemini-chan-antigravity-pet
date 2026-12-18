<p align="center">
  <img src="assets/logo.png" alt="Gemini-chan" width="104" />
</p>

<h1 align="center">Gemini-chan &amp; Claude-chan cho Google Antigravity</h1>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/Code-MIT-7964bd?style=flat-square" alt="Giấy phép mã nguồn MIT" /></a>
  <img src="https://img.shields.io/badge/Version-2.0.0-7964bd?style=flat-square" alt="Phiên bản 2.0.0" />
  <img src="https://img.shields.io/badge/Zero%20Context%20Tokens-7964bd?style=flat-square" alt="Không tốn Context Tokens" />
  <img src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-7964bd?style=flat-square" alt="macOS · Windows · Linux" />
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>Tiếng Việt</strong>
</p>

<p align="center">
  Chọn Gemini-chan hoặc Claude-chan trên thanh bên hoặc màn hình desktop.<br />Ở chế độ Auto, khi bạn đổi mô hình giữa chừng, cả hai sẽ đập tay và bàn giao công việc.
</p>

<p align="center">
  <a href="https://x.com/OrangeOrcaDraws/status/2133926590837092696"><img src="docs/images/x-demo-54s.webp" width="880" alt="Video đầy đủ về Gemini-chan và Claude-chan trên thanh bên và màn hình desktop" /></a>
</p>

<p align="center">
  <a href="https://x.com/OrangeOrcaDraws/status/2133926590837092696">Xem video có âm thanh trên X (54 giây)</a> · <a href="https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet/releases/tag/v2.0.0">Tải v2.0.0</a>
</p>

## Điểm nổi bật

- **Thanh bên (Sidebar) gốc + Cầu nối cho Antigravity IDE + Thú cưng nổi trên màn hình (tùy chọn).** Sử dụng định dạng plugin chuẩn của Antigravity (`plugin.json`, 6 lifecycle hooks trong `hooks.json` và một auxiliary-pane sidecar), tích hợp sẵn bộ mở rộng Sidebar qua kênh Node IPC không mở cổng mạng (`ide/`) dành riêng cho **Antigravity IDE**, cùng ứng dụng thú cưng nổi Electron (`Always on Top`) tùy chọn. Gemini-chan là dự án fan-made không chính thức.
- **Hai nhân vật, 37 hành động.** Trong **Actions → Character** hoặc **Character** trên menu chuột phải của thú cưng, chọn **Auto** để nhân vật thay đổi theo mô hình của cuộc trò chuyện hiện tại, hoặc chọn cố định Gemini-chan hay Claude-chan. Mỗi nhân vật có lời thoại và trang phục riêng. Claude-chan dùng 14 hoạt ảnh chính cho 37 hành động.
- **Cảnh tương tác.** Hai nhân vật có thể đập tay khi bạn đổi mô hình, bàn giao công việc khi hết hạn mức hoặc cùng xuất hiện khi Gemini và Claude làm việc song song trong hai cuộc trò chuyện.
- **Bốn bảng màu.** Vào **Settings → Sidebar → Color Theme** để chọn **Google** (mặc định), **Native**, **Aurora** hoặc **Sakura**. Thanh bên tự chuyển sáng hoặc tối theo ứng dụng.
- **API-equivalent value.** Chọn **Auto**, **Gemini** hoặc **Claude/GPT** độc lập với vòng hạn mức. Xem chi phí ước tính và số tiền tiết kiệm nhờ bộ nhớ đệm cho cuộc trò chuyện và chu kỳ hiện tại. Nhấp vào nhãn chu kỳ để chuyển giữa **Weekly** và **5h**.
- **Bộ đôi vòng tròn Hạn mức Mô hình (Quota) & Ngữ cảnh (CTX) thời gian thực.** Theo dõi hạn mức tuần & 5 giờ của nhóm mô hình Gemini cũng như Claude/GPT song song với mức sử dụng ngữ cảnh theo từng cuộc trò chuyện (`đã dùng / giới hạn` & tỷ lệ trúng bộ nhớ đệm cache) mà không tiêu tốn một token nào. Nhấp vào bất kỳ dòng hạn mức nào trong thanh bên để gắn vào vòng Quota trên màn hình, và nhấp vào từng vòng tròn để bật/tắt thẻ chi tiết.
- **Chia vạch hạn mức tuần và ngưỡng an toàn trong ngày.** Trong thanh bên **Settings → General → Weekly quota segments**, bạn có thể chọn **Weekly days**, **Custom segments**, hoặc **Off**. Chế độ `Weekly days` mặc định chọn đủ 7 ngày trong tuần; hãy bật/tắt những ngày bạn thực sự làm việc để thanh đo và vòng tròn Weekly chia đúng số vạch tương ứng. Vạch mốc hiển thị phần hạn mức nên giữ lại cho những ngày làm việc còn lại trước kỳ làm mới (ngày reset vẫn được tính nếu giờ reset rơi vào 06:00 sáng trở đi theo giờ địa phương). Nhãn **Today** hoặc **Over** sẽ xuất hiện khi mức còn lại chênh lệch ít nhất 5 điểm phần trăm so với ngưỡng chuẩn. `Custom segments` cho phép chia tùy ý từ 2–20 phần.
- **Chế độ hiển thị linh hoạt (bao gồm chế độ chỉ hiện vòng tròn).** Bật/tắt độc lập **Show Pet**, **Show Quota Ring** và **Show Context Ring**. Kéo thả riêng từng vòng Quota và Context đi bất cứ đâu trên màn hình. Bạn có thể ẩn nhân vật để chỉ giữ lại hai vòng đồng hồ gọn gàng, hoặc ẩn vòng tròn để chỉ giữ lại nhân vật.
- **Tích hợp sẵn tiếng Anh, 简体中文, 繁體中文 và 日本語.** Đổi ngôn ngữ ngay từ thanh bên hoặc menu chuột phải trên màn hình cho toàn bộ giao diện, menu, thông số chi tiết và kho lời thoại của cả 37 hành động.
- **Bong bóng thoại viền cầu vồng tinh tế & âm thanh chuông gió êm dịu.** Bong bóng nền xám đen đồng nhất với viền chuyển sắc Gemini nhẹ nhàng thông báo các cột mốc tác vụ/quota quan trọng mà không gây rối mắt. Âm thanh Web Audio (tùy chọn) phát tiếng chuông gió / đàn marimba dịu tai tương ứng với thao tác xoa đầu, chọc khi đang bận và lúc hoàn thành công việc.
- **Phản ứng tương tác & đồ chơi trên bàn làm việc.** Xoa đầu khi cô bé đang rảnh, chọc nhẹ lúc cô bé đang làm việc để xem biểu cảm “đang bận code”, hoặc lấy **Cần câu lông vũ (Feather Wand)** / **Cuộn len (Yarn Ball)** ra đùa trên màn hình. Bạn có thể ghim bất kỳ tư thế nào và nhấn **↺ Auto** bất cứ lúc nào để cô bé tiếp tục đồng bộ theo Antigravity.
- **0 token ngữ cảnh & dễ dàng mở rộng.** Toàn bộ dữ liệu hook, hạn mức và theo dõi ngữ cảnh đều xử lý cục bộ bên ngoài prompt của mô hình. Dễ dàng thêm câu thoại riêng qua `custom-quotes.json` (tiếng Anh, 简体中文, 繁體中文, 日本語) hoặc thêm trạng thái mới trong `actions.json`.

## Cài đặt nhanh

Yêu cầu **ứng dụng Antigravity Desktop** có hỗ trợ sidecar (hoặc **Antigravity IDE** với mục 4 bên dưới), **Node.js 22.12 trở lên**, và **[Antigravity CLI](https://antigravity.google/docs/cli-plugins) đã đăng nhập (`v1.5.22` trở lên để kiểm tra hạn mức qua `agy usage`)** có trong `PATH`. Người dùng Windows: Hãy dùng Mục 3 (`.\scripts\install.ps1`) hoặc Mục 4 (`.\scripts\install-ide.ps1`) bên dưới — lệnh `agy plugin install` giữ nguyên trình chạy POSIX `./scripts/run-hook.sh`, trong khi bộ cài Windows sẽ tự cấu hình `hooks.json` chạy trực tiếp qua `node`.

### 1. Cài đặt qua CLI · macOS và Linux

```sh
agy plugin install https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet
```

Khởi động lại Antigravity. Trong bảng **Overview** của cuộc trò chuyện, mở **Plugins → Gemini-chan** để bật cô bé ở khung bên phải. Nếu plugin đang tắt, hãy chạy `agy plugin enable gemini-chan` rồi khởi động lại ứng dụng.

### 2. Nhờ trực tiếp Agent của Antigravity · macOS và Linux

Sao chép câu lệnh dưới đây vào cuộc trò chuyện Antigravity và chấp thuận lệnh terminal khi được hỏi.

```text
Install Gemini-chan by running agy plugin install https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet, then tell me where to open her panel.
```

### 3. Cài đặt từ tệp ZIP hoặc bản sao cục bộ

Với **v2.0.0**, giải nén `gemini-chan-antigravity-pet-v2.0.0.zip` và mở terminal tại thư mục chứa `plugin.json`. Bỏ qua hai lệnh Git bên dưới và chạy trình cài đặt cho hệ điều hành của bạn. Trước khi nâng cấp, hãy thoát Antigravity và ứng dụng thú cưng nổi. Cài đặt cá nhân, lời thoại và trang phục tùy chỉnh được lưu trong thư mục dữ liệu riêng.

Nếu dùng mã nguồn từ Git, hãy sao chép kho mã trước.

```sh
git clone https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet.git
cd gemini-chan-antigravity-pet
```

**macOS và Linux**

```sh
chmod +x scripts/run-hook.sh
sh scripts/install.sh
```

**Windows PowerShell**

```powershell
.\scripts\install.ps1
```

Nếu chính sách thực thi (Execution Policy) của Windows chặn chạy script, bạn có thể cấp quyền tạm thời riêng cho tiến trình hiện tại:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

Bộ cài sẽ sao chép plugin gốc vào `~/.gemini/config/plugins/gemini-chan/` trên macOS/Linux hoặc `%USERPROFILE%\.gemini\config\plugins\gemini-chan\` trên Windows. Để cập nhật, giải nén tệp ZIP mới hoặc cập nhật bản sao Git, rồi chạy lại bộ cài. Khởi động lại Antigravity sau khi cài đặt hoặc cập nhật.

### 4. Tiện ích mở rộng Sidebar cho Antigravity IDE

Do khung giao diện phụ `sidecar.json` mặc định chỉ chạy trên bản ứng dụng độc lập Antigravity Desktop App, kho mã nguồn này đi kèm sẵn một bộ cầu nối VS Code WebviewView gọn nhẹ (`ide/`) giúp nhúng nguyên vẹn khung Sidebar `v2.0` của Gemini-chan & Claude-chan vào thẳng bên trong **Antigravity IDE** thông qua kênh Node IPC cục bộ (không mở bất kỳ cổng mạng nào).

**macOS và Linux**

```sh
./scripts/install-ide.sh
```

**Windows PowerShell**

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-ide.ps1
```

Sau khi bộ cài hoàn tất, nhấn **Ctrl+Shift+P** (**⌘⇧P** trên macOS) trong Antigravity IDE, chạy lệnh **Developer: Reload Window**, rồi nhấp vào biểu tượng ngôi sao **✦ Gemini-chan** trên thanh công cụ dọc (Activity Bar) hoặc dưới thanh trạng thái (Status Bar).

### Nhắc cập nhật phiên bản mới

Gemini-chan kiểm tra GitHub Releases API công khai để phát hiện phiên bản ổn định mới hơn. Yêu cầu chỉ-đọc này không gửi bất kỳ thông tin xác thực nào và bộ nhớ đệm cục bộ dùng chung giới hạn kiểm tra tự động tối đa 24 giờ một lần. Bạn có thể vào **Settings → Sidebar → Check for updates** để tắt kiểm tra tự động và ẩn biểu ngữ. **Check now** kiểm tra ngay mà không dùng bộ nhớ đệm, kể cả khi đã tắt kiểm tra tự động.

Biểu ngữ cho phép sao chép lệnh cập nhật, mở ghi chú phát hành (release notes), hoặc bỏ qua phiên bản hiện tại cho tới khi có bản cao hơn. Trên Windows, hãy chạy lệnh đã sao chép trong PowerShell tại thư mục mã nguồn đã clone.

### Khắc phục sự cố

Nếu Gemini-chan đứng yên trên Windows, hệ thống có thể đang tắt **Animation effects** (`prefers-reduced-motion: reduce`). Trong thanh bên của Gemini-chan, bật **Settings → General → Ignore Reduced Motion** để phát hoạt ảnh WebM.

## Thú cưng nổi trên màn hình Desktop (Electron)

Nhấn **Copy desktop install command** trong thanh bên khi máy chưa có Electron, sau đó dán lệnh vào terminal để cài đặt Electron tại `~/.antigravity-gemini-chan/desktop-runtime/`. Nếu cài từ thư mục mã nguồn đã clone (yêu cầu Node.js 22.12+ và npm), chạy lệnh:

```sh
node scripts/setup-desktop.mjs
```

### Điều khiển & Phím tắt

- Nhấp nút **Desktop Pet** (**桌宠** trong giao diện tiếng Trung) trên thanh bên Gemini-chan để tạm dừng hoặc gọi lại lớp phủ trên màn hình. Nếu chỉ đang hiện các vòng tròn, lần nhấp đầu tiên sẽ gọi Gemini-chan xuất hiện lại cạnh các vòng tròn.
- Nhấn **⌘⇧G** trên macOS hoặc **Ctrl+Shift+G** trên Windows/Linux để ẩn/hiện nhanh khi đang chạy, hoặc dùng menu biểu tượng dưới khay hệ thống (**System Tray**) để ẩn, hiện hoặc thoát hẳn.
- Thú cưng nổi được mở từ thanh bên sẽ tự động thoát theo khi bạn đóng Antigravity. Để phát triển cục bộ, chạy `npm install` bên trong thư mục `desktop/` (nếu thiếu tệp thực thi Electron, chạy `node node_modules/electron/install.js`), sau đó khởi chạy bằng `npm start`.
- Nhân vật và cả hai vòng tròn đều lưu tọa độ độc lập trong `unified-config.json` tại thư mục dữ liệu chạy chung. Trên Linux, hãy sử dụng phiên X11 có trình tổng hợp (compositor) hoặc XWayland có khay hệ thống.

### Chế độ hiển thị & Bộ đôi vòng tròn

- Mở **Settings → Desktop Display** hoặc menu chuột phải trên thú cưng nổi để bật/tắt độc lập **Show Pet**, **Show Quota Ring** và **Show Context Ring** theo mọi tổ hợp (kể cả chế độ chỉ hiện vòng tròn hoặc chỉ dùng trong Sidebar). Bật bất kỳ thành phần desktop nào sẽ tự khởi chạy Electron; tắt cả ba sẽ tự đóng Electron.
- Dòng đầu tiên trong menu chuột phải của từng phần tử dùng để ẩn riêng phần tử đó. Chọn **Hide Gemini-chan** hoặc **Hide Claude-chan** vẫn giữ nguyên các vòng tròn đang bật, kể cả các vòng đặt ở chế độ **Click to Show**. Chọn **Close All Desktop Windows** ở cuối menu chuột phải hoặc menu khay hệ thống để thoát hoàn toàn Electron. Thanh bên và bản desktop đồng bộ cài đặt tức thì qua `unified-config.json`.
- Mỗi vòng tròn ban đầu neo cạnh Gemini-chan và di chuyển theo cô bé cho tới khi bạn tự kéo vòng tròn sang vị trí riêng. Chọn **Reset Desktop Positions** từ menu chuột phải hoặc khay hệ thống để đưa toàn bộ về vị trí gốc và neo lại như cũ. **Settings → Layout Side** dùng để đổi bên hiển thị bong bóng thoại và vòng tròn neo. Trong thanh bên, nhấp menu trạng thái để ghim bất kỳ tư thế nào và nhấp **↺ Auto** bất cứ lúc nào để quay lại chế độ tự động theo dõi Antigravity.
- Đặt vòng tròn sang **Click to Show** nếu muốn bật/tắt vòng tròn bằng thao tác xoa đầu. Khi tắt nhân vật, các vòng tròn đang bật vẫn tiếp tục hiển thị. Ở mức **Edge Inset** mặc định bằng `0`, Gemini-chan có thể đứng sát mép trái/phải màn hình; tăng **Edge Inset** để chừa khoảng đệm hai bên (tự co giãn theo kích thước màn hình). **Show Dock / Taskbar Icon** dùng để ẩn/hiện biểu tượng ứng dụng dưới thanh tác vụ.

### Cách đọc thanh bên

| Mục | Phạm vi |
| --- | --- |
| **This conversation** | Auto tính mọi lượt gọi trong cuộc trò chuyện. Chọn Gemini hoặc Claude/GPT trên thẻ API để lọc cả hai dòng và phần chi tiết. |
| **Current cycle** | Các lượt gọi trong mọi cuộc trò chuyện trên máy thuộc nhóm đã chọn (Auto theo mô hình hiện tại). Mặc định là **Weekly**. Lựa chọn gần nhất được lưu lại, kể cả **5h**. |
| **Cache hit / Saved** | Bên trái là số token đầu vào đọc từ bộ nhớ đệm. Bên phải là số tiền ước tính tiết kiệm được so với giá đầu vào thông thường. |
| **Context** | Cửa sổ ngữ cảnh hiện tại. Tỷ lệ trúng bộ nhớ đệm chỉ tính cho lần gọi gần nhất. |

Số tiền ước tính dựa trên [bảng giá API văn bản](scripts/api-value.mjs) và dữ liệu sử dụng trên máy. Đây không phải hóa đơn hay số dư gói đăng ký. Lượt gọi chưa có giá vẫn được tính token và có thông báo. Ước tính không bao gồm phí lưu trữ. Chi phí ghi bộ nhớ đệm của Claude được tính theo mức giá 5 phút.

**Model Quotas** tự theo nhóm mô hình hiện tại. Nhấp tên nhóm để xem nhóm khác hoặc bật **Settings → Sidebar → Show all model quotas**. Nhấp **thanh hạn mức** tuần hoặc 5 giờ để gắn với vòng Quota trên desktop. Việc xem nhóm khác hoặc đổi chu kỳ API không làm thay đổi vòng này.

### Hạn mức Mô hình (Model Quotas) & Ngữ cảnh (CTX) trực tiếp

Cả hai vòng tròn có đường kính 52 CSS pixel ở kích thước chuẩn (`100%`), hiển thị thông số chính phía trên nhãn rút gọn. Mở thẻ chi tiết của vòng này sẽ tự đóng thẻ chi tiết của vòng kia.

- **Vòng Quota (Quota Ring):** Nhấp vào bất kỳ dòng hạn mức tuần hoặc 5 giờ nào trong thẻ **Model Quotas** ở thanh bên (hoặc chọn nhóm mô hình và chu kỳ trong mục **Quota Ring** của menu desktop) để liên kết với vòng tròn ngoài màn hình. Sidecar đọc hạn mức của tài khoản đang đăng nhập Antigravity CLI thông qua `agy usage --json` (tự động lùi về `agy -p /usage --output-format json` nếu bản CLI cũ không hỗ trợ lệnh con `usage`). Nhấp vào vòng tròn để mở thẻ chi tiết và làm mới số liệu. Hạn mức cũng tự động cập nhật khi khởi động, khi kết thúc một lượt agent, khi bấm làm mới thủ công và định kỳ mỗi 15 phút (nếu lần làm mới bị lỗi, số liệu thành công gần nhất được giữ lại tối đa 20 phút kể từ lần lấy số liệu đó). Sidecar kiểm tra [vị trí cài đặt CLI mặc định](https://antigravity.google/docs/cli/tutorial/) trước, sau đó đến các thư mục tuyệt đối trong `PATH`, và cuối cùng là `%USERPROFILE%\.gemini\bin\agy.exe` trên Windows.
- **Vòng Ngữ cảnh (Context / CTX Ring):** Thẻ **Context** trong thanh bên hiển thị tên mô hình hiện tại, phân bổ dung lượng theo nhóm, tỷ lệ trúng cache và sức chứa tối đa, kèm nút bật/tắt **CTX** cho vòng tròn ngoài màn hình. Bạn có thể chọn hiển thị theo phần trăm (`Percentage`) hoặc số lượng token (`Tokens`) trong **Settings**. Thẻ chi tiết và chú thích nổi hiển thị số token đã dùng trên giới hạn, phần trăm, tỷ lệ cache và 4 nhóm màu phân loại. CTX theo dõi cục bộ cuộc trò chuyện đang hoạt động trong thanh bên (kể cả phiên trống `0 / 512k`). Khi chưa có thông tin về cuộc trò chuyện từ thanh bên, CTX dùng bản ghi hội thoại cục bộ mới nhất. Vào **Settings → Sidebar** nếu muốn ẩn riêng từng thẻ hoặc ẩn toàn bộ nút điều khiển lớp phủ desktop.

### Tương tác, Đồ chơi & Nhịp sinh hoạt khi rảnh

- **Chạm & biểu cảm:** Nhấp chuột trái để xoa đầu, giữ kéo nhân vật hoặc vòng tròn để di chuyển (cô bé sẽ đung đưa chân khi được nhấc lên và lấp ló nhìn ra khi đặt sát mép màn hình), hoặc chọn **Feed Tokens** trong menu chuột phải để đút bánh token. Nhấp nhanh 3 lần lúc cô bé đang làm việc hoặc 5 lần trong vòng 6 giây lúc đang rảnh sẽ kích hoạt biểu cảm quay lưng dỗi (`pout_turn`). Khi đang ngủ, chạm lần đầu cô bé sẽ lẩm bẩm nói mớ, chạm đúp hoặc có tác vụ mới cô bé sẽ thức dậy. Nhấp vào bong bóng thoại bất kỳ để đóng nhanh.
- **Phát trọn vẹn hoạt ảnh đơn (One-shot playback):** Các phản ứng khi nhấp chuột, lời chào, ăn mừng xong việc, ăn token và vồ đồ chơi đều được phát trọn một clip. Cả thanh bên và bản desktop chuyển sang tư thế tiếp theo khi video kết thúc hoặc khi phát xong chuỗi ảnh PNG dự phòng. Nếu không nhận được tín hiệu kết thúc, hệ thống tự phục hồi sau 12 giây. Lỗi, chuỗi chạm gây dỗi hoặc thao tác đổi tư thế thủ công có thể được ưu tiên. Mỗi lần tiếp cận đồ chơi kích hoạt một phản ứng ngắn, sau đó cần chờ trước khi có thể kích hoạt lần tiếp theo.
- **Đồ chơi trên bàn (Desk toys):** Mở **Actions → Play Toy** (trong thanh bên) hoặc **Play Toy** (menu chuột phải ngoài màn hình) để lấy **Cần câu lông vũ (Feather Wand)** hoặc **Cuộn len (Yarn Ball)**. Đưa trỏ chuột lại gần để vẫy lông vũ nhử cô bé vồ lấy, hoặc nhấp vào cuộn len để đẩy bóng lăn; chọn **Put Away** hoặc nhấp đúp vào thú cưng để cất đồ chơi.
- **Chế độ Tự động (Auto mode):** Sau khi cài đặt và bật plugin gốc cùng khởi động lại Antigravity, hệ thống hooks sẽ giữ cho tư thế của cô bé đồng bộ kể cả khi bạn đóng thanh bên. Khi Antigravity không chạy, ứng dụng desktop vẫn hỗ trợ chọn tư thế thủ công, xoa đầu và chơi đồ chơi. Cả hai giao diện dùng đường dẫn `GEMINI_CHAN_DATA_DIR` nếu đó là đường dẫn tuyệt đối. Ở chế độ Auto, Gemini-chan mở bàn phím hologram khi viết code, vuốt các bảng nổi trong lúc làm việc và nghỉ 6–11 giây giữa các cử chỉ ngẫu nhiên lúc rảnh (như **360° Spin** hay **Wave Hi** trong nhóm **Chill & Vibes**, mỗi cử chỉ kết thúc khi clip phát xong hoặc sau 5,5 giây).
- **Nhịp sinh hoạt theo giờ địa phương:** Buổi sáng bắt đầu lúc `06:00`, ban ngày lúc `11:00`, buổi chiều tối lúc `17:00` và đêm khuya lúc `22:00`. Khung giờ địa phương sẽ quyết định lời chào cũng như các cử chỉ thư giãn khi rảnh, trong khi tác vụ công việc và tư thế ghim thủ công luôn giữ quyền ưu tiên cao nhất.

### Trang phục & Gói giao diện tùy chỉnh (Skin Packs)

Bộ đồ ngủ **Starlight Pajamas** được tích hợp sẵn cho Gemini-chan — mở mục **Outfit** trong cài đặt thanh bên hoặc menu màn hình để chuyển đổi giữa **Auto** (tự động mặc đồ ngủ vào ban đêm từ `22:00`), **Default** và **Starlight Pajamas**. Để thêm gói skin tự thiết kế, hãy đặt thư mục skin vào `~/.antigravity-gemini-chan/packs/skins/` (hoặc `packs/skins/` bên trong thư mục `GEMINI_CHAN_DATA_DIR` tùy chỉnh) rồi khởi động lại. Trong `pack.json`, đặt `"characterId": "claude"` cho Claude-chan. Gói cũ không có trường này vẫn dùng cho Gemini-chan.

## Danh sách 37 trạng thái hoạt ảnh

![Toàn bộ 37 trạng thái hoạt ảnh của Gemini-chan xếp trên lưới 7 cột × 6 hàng](docs/images/states-showcase.png)

*Một khung hình đại diện cho từng hoạt ảnh trong tổng số 37 trạng thái của Gemini-chan.*

| Trạng thái (`State`) | Thời điểm xuất hiện ở chế độ Auto |
| --- | --- |
| `idle` | Gemini-chan sẵn sàng chờ nhiệm vụ tiếp theo. |
| `thinking` | Agent bắt đầu suy nghĩ và lập hướng xử lý. |
| `coding` | Agent đang viết hoặc chỉnh sửa tệp mã nguồn. |
| `holo_desk` | Gemini-chan gõ phím bên bàn hologram trong lúc lập trình. |
| `holo_panels` | Gemini-chan vuốt kiểm tra các bảng thông tin nổi khi làm việc. |
| `reading` | Agent đang đọc tệp hoặc liệt kê thư mục. |
| `wrench` | Một lệnh terminal đang được thực thi. |
| `notes` | Ghi chép nhanh trong lúc suy nghĩ, đọc file, tìm kiếm, chạy lệnh hoặc nghỉ ngơi. |
| `brainstorm` | Nảy ra ý tưởng sáng tạo trong lúc suy luận. |
| `dangling` | Thú cưng đang được giữ chuột kéo đi trên màn hình. |
| `eat_tokens` | Khi bạn chọn Feed Tokens hoặc khi hoàn thành một lượt xử lý tăng thêm từ 15.000 context tokens trở lên. |
| `edge_peek` | Lấp ló nhìn ra lúc rảnh, thường xuất hiện khi đứng gần mép màn hình. |
| `running` | Chạy nhảy đùa nghịch cùng cần câu lông vũ hoặc cuộn len. |
| `done` | Một lượt tác vụ ngắn hoàn thành suôn sẻ. |
| `error` | Một công cụ gặp lỗi hoặc lượt chạy dừng sớm bất thường. |
| `low_quota` | Lời nhắc ngắn phát ngắt quãng lúc rảnh và đang thức khi nhóm hạn mức đang gắn còn dưới 20%. |
| `petting` | Khi bạn nhấp chuột trái xoa đầu Gemini-chan. |
| `pout_turn` | Nhấp nhanh 3 lần lúc cô bé đang bận làm việc, hoặc 5 lần trong 6 giây lúc đang rảnh. |
| `reset_hype` | Hạn mức từng xuống thấp vừa được làm mới đầy lại từ 90% trở lên. |
| `searching` | Agent gọi công cụ tìm kiếm, grep, truy vấn hoặc tra cứu MCP. |
| `sweat` | Phản ứng toát mồ hôi ngắn sau một lỗi công cụ khi luồng việc vẫn tiếp diễn, hoặc khi bạn chọc lúc cô bé đang bận. |
| `sleeping` | Khung giao diện không có hoạt động agent hay tương tác nào suốt 5 phút. |
| `proud` | Khoanh tay tự hào khi hoàn thành xuất sắc một lượt tác vụ kéo dài từ 20 giây trở lên. |
| `spin` | Xoay người vui vẻ khi một lượt tác vụ hoàn tất với từ 4 lần gọi công cụ trở lên. |
| `wave` | Gemini-chan vẫy tay chào bạn khi bắt đầu phiên làm việc. |
| `coffee`, `music`, `waiting`, `magic` | Các tư thế thư giãn ngắn lúc nghỉ ngơi hoặc xen kẽ trong giai đoạn làm việc phù hợp. |
| `morning_stretch` | Vươn vai buổi sáng lúc rảnh rỗi hoặc khi vừa thức dậy. |
| `noon_wrist_stretch` | Xoay cổ tay thư giãn, ưu tiên xuất hiện vào khoảng giờ nghỉ trưa. |
| `evening_lamp` | Gemini-chan thắp chiếc đèn mặt trăng khi chiều tối buông xuống. |
| `bedtime_blanket` | Cô bé kéo chăn ngôi sao chuẩn bị đi ngủ lúc đêm muộn. |
| `planet_flick` | Khẽ búng một hành tinh nhỏ đang bay quanh mình trong lúc giải lao. |
| `pet_nuzzle` | Dụi má vào tay bạn khi được xoa đầu. |
| `head_tilt_wait` | Nghiêng đầu chăm chú lắng nghe trong lúc chờ đợi. |
| `quota_half` | Ôm hũ sao kiểm tra khi nhóm hạn mức đang gắn nằm trong khoảng 20%–50% (bao gồm cả hai mốc). |

Thanh bên và thú cưng nổi sẽ luân chuyển qua các tư thế liên quan sau khoảng mỗi 5 giây khi quá trình suy nghĩ, tìm kiếm, đọc hiểu, viết code hoặc chạy lệnh diễn ra liên tục. Các lệnh gọi lặp lại trong cùng một nhóm vẫn duy trì vòng xoay êm ái. Khi tự động chuyển cảnh, tư thế đang phát sẽ chạy trọn hết vòng lặp video hiện tại trước khi nhường chỗ cho tư thế mới nhất. Công việc mới có thể bắt đầu ngay lập tức từ trạng thái đứng chờ cơ bản (`idle`), hoặc ngay sau khi cử chỉ thư giãn ngắn hiện tại kết thúc. Các tình huống báo lỗi, đổi trang phục và thao tác tương tác thủ công sẽ chuyển hình ảnh ngay lập tức. Sau đoạn hoạt ảnh hoàn thành lượt chạy, chu kỳ làm việc sẽ bắt đầu lại từ mới; còn sau một lỗi công cụ, biểu cảm toát mồ hôi có khoảng phục hồi 5 giây trước khi nhịp làm việc tiếp diễn.

Khi lấy Cần câu lông vũ ra, hãy rê chuột lại gần để thu hút sự chú ý của Gemini-chan, sau đó đưa sát hơn hoặc vẩy nhẹ để cô bé vồ lấy kèm tiếng chuông leng keng (nếu đang bật âm thanh).

Tính năng **Quiet Bubbles** được bật mặc định giúp giãn cách các câu nói bâng quơ lúc rảnh từ 90–150 giây một lần, đồng thời lọc các thông báo tác vụ và hạn mức bị trùng trong từng cuộc trò chuyện. Mỗi bong bóng hiện ít nhất 5 giây trước khi một bong bóng tự động khác có thể thay thế. Phản ứng khi xoa đầu hoặc chơi đồ chơi vẫn có thể xuất hiện ngay. Tắt **Automatic Bubbles** để ẩn thông báo tự động và các câu nói lúc rảnh. Nhấp vào một vòng tròn trên desktop để mở hoặc đóng thẻ chi tiết, hoặc nhấp vào vòng còn lại để đổi thẻ.

## Quyền riêng tư & Phạm vi hoạt động

Plugin đọc nhật ký trò chuyện của Antigravity trên máy để tính mức sử dụng ngữ cảnh, chi phí API ước tính và khoản tiết kiệm nhờ bộ nhớ đệm. Hạn mức được lấy qua Antigravity CLI đã đăng nhập. Các phép tính được thực hiện trên máy và nội dung cuộc trò chuyện không được gửi lên GitHub. Bạn có thể tắt kiểm tra phiên bản mới trên GitHub trong **Settings → Sidebar**.

Dự án giữ đúng định hướng là một người bạn đồng hành WebM nhẹ nhàng — không can thiệp gửi tin nhắn, không tự mở hội thoại, không chặn quyền phê duyệt công cụ và không nhồi nhét bộ dựng 3D/Live2D nặng nề. Nếu muốn tùy biến thành một trung tâm điều khiển lớn hơn, bạn hoàn toàn có thể fork kho mã nguồn MIT này.

## Lộ trình phát triển (Roadmap)

- **Giọng nói cục bộ (Local voice lines):** Tùy chọn phát các câu thoại ghi âm ngắn có thanh âm lượng, thời gian hồi và gói giọng nói riêng.
- **Mở rộng kho hoạt ảnh WebM:** Bổ sung thêm nhiều tư thế sinh hoạt đời thường, biểu cảm cảm xúc và phản ứng theo từng mốc quota.

## Tự thêm lời thoại của riêng bạn

Tạo tệp `custom-quotes.json` trong `~/.antigravity-gemini-chan/` trên macOS/Linux hoặc `%USERPROFILE%\.antigravity-gemini-chan\` trên Windows (nếu bạn đặt biến môi trường `GEMINI_CHAN_DATA_DIR` thành một đường dẫn tuyệt đối thì đặt tệp tại thư mục đó). Mỗi khóa bên trong `states` tương ứng với một ID hành động. Khi một sự kiện hoặc tương tác kích hoạt hành động, bong bóng thoại sẽ lấy câu từ nhóm tương ứng.

```json
{
  "states": {
    "coffee": ["Một ly espresso nữa thôi rồi mình ship code."],
    "petting": ["Ưm... cho xoa đầu thêm một cái nữa thôi đấy."]
  }
}
```

Các mục trong `states` và `ambient` gốc sẽ mở rộng kho câu thoại tiếng Anh. Bạn có thể thêm cấu trúc tương tự dưới `languages.zh`, `languages["zh-TW"]` hoặc `languages.ja` cho tiếng Trung giản thể, phồn thể hoặc tiếng Nhật. Cả hai giao diện đều bỏ qua các câu trùng lặp hoặc để trống. Mở lại khung Sidebar hoặc khởi động lại ứng dụng thú cưng nổi để nạp câu thoại mới.

## Tự thêm trạng thái hoạt ảnh mới

1. Đặt hai ảnh PNG nền trong suốt vào [`assets/states/`](assets/states/), ưu tiên cùng kích thước khung `512 × 512` để nhân vật không bị lệch vị trí. Nếu có video, thêm tệp VP9 nền trong suốt đặt tên `<action-id>.webm` vào `assets/videos/`.
2. Khai báo thêm đối tượng hành động vào [`sidecars/gemini_chan/actions.json`](sidecars/gemini_chan/actions.json) với `id` duy nhất, nhãn `label`, nhóm `work` / `reaction` / `vibe`, biểu tượng `icon`, độ trễ khung hình `frameMs` (mili-giây), danh sách hai tệp ảnh trong `frames` và kiểu bong bóng `bubbleStyle` (`speech`, `thought`, `burst` hoặc `love`). Thêm `"idleAmbient": true` nếu muốn đưa tư thế này vào vòng xoay ngẫu nhiên lúc rảnh.
3. Bổ sung lời thoại cho ID mới trong `custom-quotes.json` hoặc trực tiếp trong [`quotes.json`](sidecars/gemini_chan/quotes.json). Thêm ánh xạ cho Claude-chan trong [character-registry.mjs](scripts/character-registry.mjs).
4. Cài đặt lại từ bản mã nguồn cục bộ và khởi động lại Antigravity để chọn trạng thái mới trong menu.

## Liên kết cùng chuỗi dự án

| Người bạn đồng hành | Ngôi nhà của cô bé |
| --- | --- |
| [dsh-pet](https://github.com/OrangeOrcaDraws/dsh-pet) | DeepSeek Harness |
| [GPT-chan](https://github.com/OrangeOrcaDraws/gpt-chan-codex-pet) | Codex Desktop |
| [Gemini-chan](https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet) | Google Antigravity |

Tranh minh họa nhân vật và cập nhật từ [@OrangeOrcaDraws trên X](https://x.com/OrangeOrcaDraws).

## Giấy phép (License)

Mã nguồn phát hành theo giấy phép [MIT](LICENSE) © 2026 OrangeOrcaDraws. Tranh vẽ nhân vật gốc và ảnh minh họa được phép sử dụng cho mục đích phi thương mại khi ghi nguồn @OrangeOrcaDraws. Xem chi tiết tại [LICENSE](LICENSE).

Ý tưởng nhân vật lấy cảm hứng từ ZipZipPipe & cộng đồng LLM-chan (CC BY-NC-SA 4.0).
