import os
import shutil
import uuid
import time
from typing import List

from fastapi import FastAPI, UploadFile, File, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel
from dotenv import load_dotenv

from PyPDF2 import PdfReader
from langchain.text_splitter import CharacterTextSplitter
from langchain_groq import ChatGroq
from langchain_core.messages import HumanMessage
from langchain_core.documents import Document
from langchain_community.vectorstores import Chroma
import chromadb
from chromadb.utils import embedding_functions

# Load environment variables
load_dotenv()
os.environ["ANONYMIZED_TELEMETRY"] = "False"
CURRENT_FILE = None

GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY")
GROQ_API_KEY = os.getenv("GROQ_API_KEY")

app = FastAPI(title="Chat with Multiple PDFs API")

# Ensure directories exist
os.makedirs("templates", exist_ok=True)
os.makedirs("static", exist_ok=True)
os.makedirs("uploads", exist_ok=True)

# Mount static files and templates
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

VECTORSTORE = None

class AskRequest(BaseModel):
    question: str

# -------- PDF TEXT EXTRACTION --------
def get_pdf_text(pdf_paths: List[str]) -> str:
    text = ""
    for path in pdf_paths:
        with open(path, "rb") as f:
            pdf_reader = PdfReader(f)
            for page in pdf_reader.pages:
                extracted = page.extract_text()
                if extracted:
                    text += extracted
    
    return text

# -------- TEXT SPLITTING --------
def get_text_chunks(text: str) -> List[str]:
    text_splitter = CharacterTextSplitter(
        separator="\n",
        chunk_size=300,   # smaller chunks to avoid timeout
        chunk_overlap=50
    )
    chunks = text_splitter.split_text(text)
    return chunks

# -------- VECTOR STORE WITH BATCH EMBEDDING --------


def get_vectorstore(text_chunks: List[str], file_name: str):
    client = chromadb.Client()

    embedding_function = embedding_functions.SentenceTransformerEmbeddingFunction(
        model_name="all-MiniLM-L6-v2"
    )

    collection = client.get_or_create_collection(
        name="pdf_collection",
        embedding_function=embedding_function
    )

    print("Total chunks:", len(text_chunks))

    for i, chunk in enumerate(text_chunks):
        collection.add(
            documents=[chunk],
            ids=[str(uuid.uuid4())],
            metadatas=[{"source": file_name}]
        )

        if i % 10 == 0:
            print(f"Stored {i} chunks")

    print("Vectorstore ready!")
    return collection

# -------- ROUTES --------
@app.get("/", response_class=HTMLResponse)
async def read_root(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})

@app.post("/upload")
async def upload_pdfs(files: List[UploadFile] = File(...)):
    global VECTORSTORE

    saved_paths = []
    try:
        for file in files:
            file_path = f"uploads/{uuid.uuid4()}_{file.filename}"
            with open(file_path, "wb") as buffer:
                shutil.copyfileobj(file.file, buffer)
            saved_paths.append(file_path)

        raw_text = get_pdf_text(saved_paths)
        print("Extracted text length:", len(raw_text))

        if not raw_text.strip():
            raise HTTPException(status_code=400, detail="No text found in PDF.")

        text_chunks = get_text_chunks(raw_text)
        print("Number of chunks:", len(text_chunks))

        global VECTORSTORE, CURRENT_FILE
        CURRENT_FILE = os.path.basename(saved_paths[0])
        VECTORSTORE = get_vectorstore(text_chunks, CURRENT_FILE)

        return {"message": "PDFs processed successfully!", "chunks": len(text_chunks)}

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        for path in saved_paths:
            if os.path.exists(path):
                os.remove(path)

@app.post("/ask")
async def ask_question(request_body: AskRequest):
    global VECTORSTORE

    if VECTORSTORE is None:
        raise HTTPException(status_code=400, detail="Upload PDFs first.")

    try:
        question = request_body.question

        results = VECTORSTORE.query(
            query_texts=[question],
            where={"source": CURRENT_FILE},
            n_results=3
        )

        context = "\n".join(results["documents"][0])

        llm = ChatGroq(
            groq_api_key=GROQ_API_KEY,
            model_name="llama-3.1-8b-instant",
            temperature=0.3
        )

        prompt = f"""
            You are a Customer Support Assistant for Goodwill Company.

            Your job is to answer employee or customer questions based only on the company policy documents provided in the context.

            Rules:
            - Answer politely and professionally.
            - Answer only from the given context.
            - If the answer is not in the context, say:
            "I’m sorry, I could not find that information in the company policy."
            - Do not make up answers.
            - Keep answers clear and short.
            - If it is a policy question, mention the policy clearly.

            Context:
            {context}

            Question:
            {question}

            Answer as a professional customer support assistant:
         """

        response = llm.invoke([HumanMessage(content=prompt)])

        return {"answer": response.content}

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# -------- RUN SERVER --------
if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)