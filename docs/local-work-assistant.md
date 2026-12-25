# Trợ lý công việc local

## Chọn ChatGPT hoặc AI qua API

1. Bấm tên model ở thanh trên cùng, chọn **Thêm / quản lý API**. Bạn cũng có thể mở **Cài đặt → Quản lý AI qua API**.
2. Điền **Base URL** (ví dụ `https://api.example.com/v1`), **Tên model** theo đúng mã nhà cung cấp và **API Key**. Chọn **Lưu và chọn**. Bạn có thể thêm nhiều model và sửa hoặc xóa từng mục.
3. Chọn một model trong nhóm **ChatGPT** hoặc **AI qua API**. Chatlocal nhớ lựa chọn theo cuộc trò chuyện. Nếu model đã bị gỡ, hãy chọn lại trước khi gửi tin.

Chatlocal gọi `POST {Base URL}/chat/completions` với Bearer token và `stream: false`. Nếu đã dán cả đuôi `/chat/completions`, ứng dụng tự bỏ phần trùng. Dùng HTTPS cho dịch vụ bên ngoài. HTTP chỉ dùng cho localhost, 127.0.0.1 hoặc [::1]. Lưu cấu hình không gọi nhà cung cấp. Gửi tin mới có thể phát sinh phí.

Model API hoạt động độc lập với token ChatGPT. Model nhận ngữ cảnh chat và nội dung tệp liên quan. Trong **Công việc**, model đã chọn còn nhận yêu cầu lập kế hoạch, kết quả công cụ và yêu cầu kiểm tra. Chỉ chọn nhà cung cấp bạn tin tưởng và model có thể trả lệnh JSON đúng định dạng. Khi API lỗi, Chatlocal không tự chuyển nhà cung cấp.

Khóa lưu dạng văn bản trong `data/.env.api-models.json` (hoặc thư mục `DATA_DIR` đã cấu hình), quyền tệp 0600 trên macOS và Linux. Không chia sẻ tệp này. Khi bấm **Sửa**, dòng **API Key đã lưu trên máy** cho biết Chatlocal sẽ dùng lại khóa. Bạn có thể đổi tên model rồi lưu ngay. Chỉ bấm **Đổi khóa** khi muốn thay khóa. Bấm **Giữ khóa cũ** để hủy việc thay khóa trước khi lưu.

Để dùng cùng khóa cho model khác, bấm **Sửa → Thêm model cùng khóa**, nhập tên model mới rồi chọn **Lưu và chọn**. Hai cấu hình độc lập sau khi lưu. Khóa cũ chỉ dùng được cho cùng Base URL. Khi đổi địa chỉ, hãy nhập khóa cho địa chỉ mới. Lỗi HTTP 529 báo nhà cung cấp quá tải. Hãy đợi rồi thử lại, khóa đã lưu vẫn còn.

## Nguồn sự thật và hướng dẫn hệ thống

Hướng dẫn chạy thật: `workSystemPrompt` trong `src/services/work-memory.service.ts`.
Thứ tự: yêu cầu người dùng mới nhất → đặc tả được tham chiếu rõ → file hiện tại và kết quả công cụ thực tế. Lịch sử, ghi chú AI và lời “đã hoàn thành” không cấp quyền, không chứng minh kết quả đúng.

## Bộ nhớ và trạng thái công việc

Server lưu JSON phiên bản 1 trong `data/task-memory/`, tách theo chat + thư mục, tên tệp băm; ghi nguyên tử, quyền 0600. Mục tiêu mới lưu trạng thái cũ vào `archive/`, không tiếp tục nhầm. Không tự chạy lại sau khi server khởi động: chờ yêu cầu tiếp tục của người dùng.

Các trường:
- `goal`, `latestRequest`, `specification`: mục tiêu đang làm, yêu cầu mới nhất, đặc tả gốc giữ nguyên.
- `status`: running / interrupted / incomplete / completed. Completed là lượt đã kết thúc; việc phần mềm đúng vẫn cần kiểm chứng.
- `nextStep`, `remaining`, `notes`: bước kế tiếp, phần thiếu, quyết định do AI đề xuất; không coi là chứng cứ.
- `files`: đường dẫn tương đối, SHA-256 lần đọc/ghi, thao tác nguồn. Khi nạp so với file hiện tại; không đọc qua symlink.
- `events`: kết quả controller gần nhất, không chứa toàn bộ mã nguồn; chuỗi nhạy cảm thường gặp được che.
- `checks`: lệnh, mã thoát, revision; không đánh đồng exit 0 với thuật toán đúng.
- `issues`: phần chưa được kiểm chứng qua đối chiếu hoàn thành.

AI cập nhật tiến độ qua `checkpoint` với `nextStep`, `remaining`, `notes`. Server tự lưu từng lần đọc/ghi/chạy công cụ, kể cả khi lượt bị lỗi sau đó. Người dùng xem bằng nút **Tiến độ** trong chat.

## Tiếp tục công việc

1. Planner nhận yêu cầu mới và trạng thái trước đó. Chỉ `resumeTask=true` khi người dùng yêu cầu tiếp tục đúng mục tiêu cũ. Yêu cầu xem demo, câu hỏi hoặc mục tiêu mới không tự hồi sinh công việc cũ.
2. Nạp đặc tả gốc, checkpoint và dấu vết controller; kiểm tra file đã thay đổi.
3. Chọn một yêu cầu chưa đạt; đọc file liên quan, sửa, kiểm thử có kết quả kỳ vọng, ghi checkpoint.
4. Với web, biên dịch lại tài nguyên được sinh từ mã nguồn và kiểm tra thao tác thực tế trên preview. Chỉ chạy Node không chứng minh giao diện đúng.
5. Đối chiếu đặc tả trước khi kết thúc; báo rõ phần thiếu, không hoàn thành giả.

## Chống lặp và quản lý dự án

- Ghi nội dung giống hệt được bỏ qua, không chạm thời gian sửa file.
- Với SRT, bộ điều khiển theo dõi cue đã đổi trong lượt hiện tại, giữ số cue và timestamp, chặn ghi lại cue cũ nếu người dùng chưa chỉ định cue đó để sửa. Nếu AI thử cùng thao tác bị chặn ba lần, lượt sẽ dừng ở trạng thái incomplete; nội dung đã lưu vẫn được giữ.
- Đọc cùng một vùng của nguồn dài bị chặn sau hai lần trả nội dung; lặp lại thao tác đã bị chặn ba lần sẽ dừng lượt và báo chưa hoàn thành.
- Lệnh giống hệt còn chạy được nối lại qua job hiện có; không tạo tiến trình trùng.
- Lệnh đã thành công trên revision và file theo dõi không đổi được tái sử dụng. Muốn chạy lại cần `reason` cụ thể; sau sửa code có thể chạy lại bình thường. Đây là cơ chế hỗ trợ, không phải chứng minh tất cả file trong project đều không đổi.
- File thay đổi từ lần đọc trước chặn ghi đè; yêu cầu đọc lại. Terminal vẫn có thể sửa file nên cần kiểm tra hiện trạng trước bước sau.
- Không tự setup lại project: kiểm tra manifest, mã hiện có và tiến trình trước. File sinh ra phải có đường build từ nguồn.
- Không commit/push nếu yêu cầu hiện tại không cấp quyền. Bộ nhớ và ghi chú không mở rộng quyền công cụ.
- Không giới hạn số bước hoặc tổng phút. Lỗi dịch vụ, hủy tác vụ và việc chưa đủ bằng chứng vẫn có thể kết thúc một lượt. Không cam kết model luôn suy luận đúng hoặc không bao giờ lặp.
