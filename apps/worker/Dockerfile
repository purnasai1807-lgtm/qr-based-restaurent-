FROM python:3.13-slim
WORKDIR /app
COPY apps/api/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY apps/api ./apps/api
COPY apps/worker ./apps/worker
CMD ["python", "apps/worker/main.py"]
