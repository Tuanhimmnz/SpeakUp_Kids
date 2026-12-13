FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SPEECH_CACHE=/models \
    SPEECH_DEVICE=cpu \
    SPEECH_COMPUTE_TYPE=int8 \
    SPEECH_LANGUAGE=vi \
    HF_HOME=/models/_hf_home \
    HF_HUB_CACHE=/models/_hf_home/hub \
    HUGGINGFACE_HUB_CACHE=/models/_hf_home/hub \
    HF_XET_CACHE=/models/_hf_home/xet
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 10001 speakup \
    && useradd -u 10001 -g speakup -m -s /usr/sbin/nologin speakup
WORKDIR /app
COPY services/speech/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt
COPY services/speech /app
RUN mkdir -p /models /models/_hf_home/hub /models/_hf_home/xet \
    && chown -R 10001:10001 /app /models
USER 10001:10001
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=10 \
    CMD ["python", "-B", "-c", "import sys, urllib.request; resp = urllib.request.urlopen('http://127.0.0.1:8001/ready', timeout=4); sys.exit(0 if resp.status == 200 else 1)"]
CMD ["python", "-B", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8001", "--no-access-log"]
