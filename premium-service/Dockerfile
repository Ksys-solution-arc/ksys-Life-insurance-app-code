FROM python:3.12-slim
RUN useradd --system --uid 10001 --no-create-home app
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
EXPOSE 8083
USER app
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8083"]
