FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    AI_MODEL_CACHE_DIR=/models \
    AI_ALLOW_MODEL_DOWNLOAD=0 \
    AI_LLM_ENABLED=1 \
    AI_CPU_THREADS=2 \
    HF_HOME=/models/_hf_home \
    HF_HUB_CACHE=/models/_hf_home/hub \
    HUGGINGFACE_HUB_CACHE=/models/_hf_home/hub \
    HF_XET_CACHE=/models/_hf_home/xet
RUN groupadd -g 10001 speakup \
    && useradd -u 10001 -g speakup -m -s /usr/sbin/nologin speakup
WORKDIR /app
COPY services/ai/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt
COPY services/ai /app
RUN mkdir -p /models /models/_hf_home/hub /models/_hf_home/xet \
    && chown -R 10001:10001 /app /models
USER 10001:10001
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=10 \
    CMD ["python", "-B", "-c", "import sys, urllib.request; resp = urllib.request.urlopen('http://127.0.0.1:8002/health', timeout=4); sys.exit(0 if resp.status == 200 else 1)"]
CMD ["python", "-B", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8002", "--no-access-log"]
