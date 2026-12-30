# Android simulator (Redroid + Appium)

Không cần KVM. Redroid chạy Android trên kernel host (cần `binder`), Appium kết nối qua adb.

## Chạy
```
docker compose up -d --build
docker compose ps        # appium healthy = sẵn sàng
```

## Cho container AI Agent kết nối
Network `agent-net` được tạo bởi compose này. Container agent join network đó:

```
docker run --network agent-net ...
# hoặc trong compose của agent:
# networks: { agent-net: { external: true } }
```

Appium URL từ agent: `http://appium:4723`

Capabilities:
```json
{
  "platformName": "Android",
  "appium:automationName": "UiAutomator2",
  "appium:udid": "redroid:5555"
}
```

## Lưu ý
- Redroid cần `privileged` và kernel có `binder`.
- Không có GPU: render bằng CPU (`gpu_mode=guest`).
- Appium không có xác thực: không publish 4723 ra ngoài host.
- Dự phòng: dùng thiết bị thật qua `adb connect` và đặt `ANDROID_DEVICE`, bỏ service `redroid`.
