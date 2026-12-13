# ADR 0001 Local modular monolith và Node Python bridge

Status: accepted for G1, 2026-10-11.

## Context

Workspace mới, một người+AI giả định, cần giải thích trong bảo vệ và Docker Compose; web+native cùng nghiệp vụ. Alternates: nhiều microservice; Python tự đọc BullMQ; cloud ASR; full server Python. Chưa có evidence cần tách business services.

## Decision

Nest/Prisma/PostgreSQL sở hữu business; Node worker cùng backend module gọi FastAPI local; BullMQ at-least-once; S3 adapter; controlled polling. Invariants/schema code canonical, không hai formula scoring. S3Proxy 4.1.1 filesystem backend có auth SigV4 cho local checkpoint; AWS SDK adapter cho đường đổi provider. Candidate s3rver bị loại sau audit high dicer/busboy, không dùng downgrade mù hoặc audit fix --force.

## Consequences

Ít ownership split và dễ test; vẫn cần queue/database failure recovery. Local filesystem S3Proxy không chứng minh S3 production reliability hoặc encryption-at-rest. CPU ASR trước, GPU chỉ khi đo tương thích. No Kubernetes/Kafka/Supabase migration. Nếu Docker chưa chạy, code/tests độc lập tiếp tục nhưng live gate không được PASS.
