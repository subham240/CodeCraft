from __future__ import annotations

from app.services.code_parser import parse_source_file


def test_parse_python_symbols_and_routes():
    code = '''from fastapi import APIRouter
from app.db import get_session

router = APIRouter()

class UserService:
    def authenticate(self, email: str, password: str) -> bool:
        """Verify user password."""
        return verify_hash(email, password)

@router.get("/users")
def list_users(limit: int = 10):
    return fetch_all(limit)
'''
    parsed = parse_source_file("repo-1", "app/users.py", code)
    assert parsed.language == "python"
    assert "fastapi" in parsed.imports
    names = [s.qualified_name for s in parsed.symbols]
    assert "UserService" in names
    assert "UserService.authenticate" in names
    assert "list_users" in names

    auth_sym = next(s for s in parsed.symbols if s.qualified_name == "UserService.authenticate")
    assert auth_sym.symbol_type == "method"
    assert "verify_hash" in auth_sym.calls
    assert auth_sym.start_line == 7
    assert len(parsed.api_routes) == 1
    assert parsed.api_routes[0]["method"] == "GET"
    assert parsed.api_routes[0]["path"] == "/users"
    assert len(parsed.chunks) >= 2


def test_parse_typescript_and_java_and_cpp():
    ts_code = '''import axios from 'axios';

export const LoginForm = (props: { onDone: () => void }) => {
  return axios.post('/api/auth/login', {});
};

export function helperCalc(x: number): number {
  return x * 2;
}
'''
    ts_parsed = parse_source_file("repo-1", "src/LoginForm.tsx", ts_code)
    assert ts_parsed.language == "tsx"
    assert "axios" in ts_parsed.imports
    ts_names = {s.name: s for s in ts_parsed.symbols}
    assert "LoginForm" in ts_names
    assert ts_names["LoginForm"].symbol_type == "component"
    assert "helperCalc" in ts_names

    java_code = '''import java.util.List;
public class AuthController {
    public String login(String user) {
        return validate(user);
    }
}
'''
    java_parsed = parse_source_file("repo-1", "src/AuthController.java", java_code)
    assert java_parsed.language == "java"
    assert any(s.qualified_name == "AuthController.login" for s in java_parsed.symbols)

    cpp_code = '''#include <iostream>
int computeSum(int a, int b) {
    return a + b;
}
'''
    cpp_parsed = parse_source_file("repo-1", "native/math.cpp", cpp_code)
    assert cpp_parsed.language == "cpp"
    assert "iostream" in cpp_parsed.imports
    assert any(s.name == "computeSum" for s in cpp_parsed.symbols)
