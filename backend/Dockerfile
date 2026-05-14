FROM python:3.12-slim

# Install system dependencies, notably tesseract-ocr for PyMuPDF OCR
RUN apt-get update && apt-get install -y \
    tesseract-ocr \
    tesseract-ocr-eng \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install uv for fast Python dependency management
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

# Set up working directory
WORKDIR /app

# Copy dependency files first for caching
COPY pyproject.toml uv.lock ./

# Install dependencies using uv
RUN uv sync --frozen --no-cache

# Copy application source
COPY . .

# Set virtual environment path
ENV PATH="/app/.venv/bin:$PATH"
# Point to our persistent storage folder
ENV STORAGE_DIR="/app/data"

# Create storage directory so it exists before the volume mounts
RUN mkdir -p /app/data

# Expose the Railway dynamic port (default 8000)
EXPOSE 8000

# Start Uvicorn
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
