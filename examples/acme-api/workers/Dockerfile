# Arka plan işçisi: Python tabanlı, ayrı bir imaj.
FROM python:3.8-slim

WORKDIR /worker
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .

CMD ["python", "-m", "worker"]
